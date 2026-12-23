//! What the app knows about the event a destination holds: its categories
//! (lectures from the agenda, partners, group photos, breaks, own ones), the
//! labels given to photos by hand, each camera's clock offset and the event's
//! own values (its date), and the JPG corrections per category and per photo.
//! `.fotocull/event-<machine>.json`, one file per computer, all of them read,
//! like the sessions.
//!
//! Every value is a register: per key the latest write wins, and clearing one
//! writes a tombstone that wins over older values written elsewhere. Labels are
//! registers per photo and category, so two people labelling one photo with
//! different categories at once both keep theirs. The values are the app's own
//! JSON; sections a later version adds are kept when this one rewrites its file.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

use crate::manifest::{shard_files, write_atomic};
use crate::roots::Roots;
use crate::shard::{load_own, locked, now_ms, read_json, PerDest};

/// A value and when it was written (ms since 1970); no value is a tombstone.
#[derive(Serialize, Deserialize, Clone, Debug)]
struct Reg {
    #[serde(default)]
    v: Option<Value>,
    ts: u64,
}

type Regs = HashMap<String, Reg>;

/// One computer's file.
#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Shard {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    event: Regs,
    #[serde(default)]
    categories: Regs,
    /// Photo hash → category id → register.
    #[serde(default)]
    labels: HashMap<String, Regs>,
    #[serde(default)]
    clocks: Regs,
    /// Category id → its JPG correction.
    #[serde(default)]
    adjust: Regs,
    /// Photo hash → a correction of its own, in place of its categories'.
    #[serde(default)]
    photo_adjust: Regs,
    /// Sections written by later versions, kept as they are.
    #[serde(flatten)]
    other: serde_json::Map<String, Value>,
}

/// Every computer's values, merged, without tombstones.
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct EventView {
    pub event: HashMap<String, Value>,
    pub categories: HashMap<String, Value>,
    pub labels: HashMap<String, HashMap<String, Value>>,
    pub clocks: HashMap<String, Value>,
    pub adjust: HashMap<String, Value>,
    pub photo_adjust: HashMap<String, Value>,
}

/// Changes since the last save: a value, or `None` to clear one.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EventDelta {
    #[serde(default)]
    pub event: HashMap<String, Option<Value>>,
    #[serde(default)]
    pub categories: HashMap<String, Option<Value>>,
    #[serde(default)]
    pub labels: HashMap<String, HashMap<String, Option<Value>>>,
    #[serde(default)]
    pub clocks: HashMap<String, Option<Value>>,
    #[serde(default)]
    pub adjust: HashMap<String, Option<Value>>,
    #[serde(default)]
    pub photo_adjust: HashMap<String, Option<Value>>,
}

fn own_path(dest_dir: &str, machine: &str) -> PathBuf {
    crate::shard::own_path(dest_dir, "event", machine)
}

/// The latest register per key; ties go to the later map.
fn latest<'a>(maps: impl Iterator<Item = &'a Regs>) -> HashMap<&'a str, &'a Reg> {
    let mut best: HashMap<&str, &Reg> = HashMap::new();
    for map in maps {
        for (key, reg) in map {
            match best.get(key.as_str()) {
                Some(have) if have.ts > reg.ts => {}
                _ => {
                    best.insert(key, reg);
                }
            }
        }
    }
    best
}

fn values(best: HashMap<&str, &Reg>) -> HashMap<String, Value> {
    best.into_iter()
        .filter_map(|(k, r)| r.v.clone().map(|v| (k.to_string(), v)))
        .collect()
}

fn merge(shards: &[Shard]) -> EventView {
    let hashes: HashSet<&String> = shards.iter().flat_map(|s| s.labels.keys()).collect();
    let labels = hashes
        .into_iter()
        .map(|h| (h.clone(), values(latest(shards.iter().filter_map(|s| s.labels.get(h))))))
        .filter(|(_, cats)| !cats.is_empty())
        .collect();
    EventView {
        event: values(latest(shards.iter().map(|s| &s.event))),
        categories: values(latest(shards.iter().map(|s| &s.categories))),
        labels,
        clocks: values(latest(shards.iter().map(|s| &s.clocks))),
        adjust: values(latest(shards.iter().map(|s| &s.adjust))),
        photo_adjust: values(latest(shards.iter().map(|s| &s.photo_adjust))),
    }
}

/// Key of one register across sections, for the newest time seen.
fn seen_key(section: &str, key: &str) -> String {
    format!("{section}\u{1f}{key}")
}

/// This computer's file of one destination, kept in memory between saves.
#[derive(Clone)]
pub struct Open {
    dest_dir: String,
    machine: String,
    shard: Shard,
    /// Newest time any computer wrote each register with, as last read. A
    /// change made after seeing a value is newer than it, even when the other
    /// computer's clock runs ahead.
    seen: HashMap<String, u64>,
}

impl Open {
    fn load(dest_dir: &str, machine: &str) -> Self {
        Open {
            dest_dir: dest_dir.to_string(),
            machine: machine.to_string(),
            shard: load_own(&own_path(dest_dir, machine)).unwrap_or_default(),
            seen: HashMap::new(),
        }
    }

    fn apply(&mut self, delta: EventDelta, ts: u64) {
        let seen = &self.seen;
        let put = |map: &mut Regs, section: &str, changes: HashMap<String, Option<Value>>| {
            for (key, v) in changes {
                let mut at = ts;
                if let Some(r) = map.get(&key) {
                    at = at.max(r.ts + 1);
                }
                if let Some(t) = seen.get(&seen_key(section, &key)) {
                    at = at.max(t + 1);
                }
                map.insert(key, Reg { v, ts: at });
            }
        };
        put(&mut self.shard.event, "event", delta.event);
        put(&mut self.shard.categories, "categories", delta.categories);
        put(&mut self.shard.clocks, "clocks", delta.clocks);
        put(&mut self.shard.adjust, "adjust", delta.adjust);
        put(&mut self.shard.photo_adjust, "photoAdjust", delta.photo_adjust);
        for (hash, changes) in delta.labels {
            let map = self.shard.labels.entry(hash.clone()).or_default();
            put(map, &format!("labels\u{1f}{hash}"), changes);
        }
    }

    fn save(&mut self) -> Result<(), String> {
        self.shard.version = 1;
        let json = serde_json::to_string_pretty(&self.shard)
            .map_err(|e| format!("Cannot serialize event: {e}"))?;
        write_atomic(&own_path(&self.dest_dir, &self.machine), json.as_bytes())
    }

    /// Every computer's values; this computer's from memory.
    fn view(&mut self) -> EventView {
        let own = own_path(&self.dest_dir, &self.machine);
        let mut shards: Vec<Shard> = shard_files(&self.dest_dir, "event-")
            .into_iter()
            .filter(|p| *p != own)
            .filter_map(|p| read_json(&p).map_err(|e| eprintln!("fotocull: {e}")).ok())
            .collect();
        shards.push(self.shard.clone());
        self.seen.clear();
        for s in &shards {
            let mut note = |section: &str, map: &Regs| {
                for (key, r) in map {
                    let t = self.seen.entry(seen_key(section, key)).or_default();
                    *t = (*t).max(r.ts);
                }
            };
            note("event", &s.event);
            note("categories", &s.categories);
            note("clocks", &s.clocks);
            note("adjust", &s.adjust);
            note("photoAdjust", &s.photo_adjust);
            for (hash, map) in &s.labels {
                note(&format!("labels\u{1f}{hash}"), map);
            }
        }
        merge(&shards)
    }
}

/// Tauri managed state: the open destinations.
pub type Events = PerDest<Open>;

fn open_in(state: &Events, dest_dir: &str, machine: &str) -> EventView {
    let slot = state.slot(dest_dir);
    let mut guard = locked(&slot);
    let mut open = Open::load(dest_dir, machine);
    let view = open.view();
    *guard = Some(open);
    view
}

fn put_in(state: &Events, dest_dir: &str, machine: &str, delta: EventDelta, ts: u64) -> Result<(), String> {
    let slot = state.slot(dest_dir);
    let mut guard = locked(&slot);
    let mut next = match &*guard {
        Some(open) => open.clone(),
        None => Open::load(dest_dir, machine),
    };
    next.apply(delta, ts);
    next.save()?;
    // Only what was written: a change that failed can be undone before the next
    // save, and must not go along with it.
    *guard = Some(next);
    Ok(())
}

/// Open the destination's event: every computer's values merged.
#[tauri::command]
pub async fn event_open(
    app: AppHandle,
    dest_dir: String,
) -> Result<EventView, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Roots>().check_dest(&dest_dir)?;
        Ok(open_in(&app.state::<Events>(), &dest_dir, crate::machine::id()))
    })
    .await
    .map_err(|e| format!("Event read aborted: {e}"))?
}

/// Save changes made since the last save to this computer's file.
#[tauri::command]
pub async fn event_put(
    app: AppHandle,
    dest_dir: String,
    delta: EventDelta,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Roots>().check_dest(&dest_dir)?;
        put_in(&app.state::<Events>(), &dest_dir, crate::machine::id(), delta, now_ms())
    })
    .await
    .map_err(|e| format!("Event save aborted: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn scratch(name: &str) -> String {
        let dir = std::env::temp_dir().join(format!("fotocull-event-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.to_string_lossy().to_string()
    }

    fn label(hash: &str, cat: &str, v: Option<bool>) -> EventDelta {
        EventDelta {
            labels: HashMap::from([(
                hash.to_string(),
                HashMap::from([(cat.to_string(), v.map(Value::Bool))]),
            )]),
            ..Default::default()
        }
    }

    #[test]
    fn labels_merge_per_photo_and_category() {
        let dest = scratch("labels");
        let (a, b) = (Events::default(), Events::default());
        // Two people label one photo at once, each with another category.
        put_in(&a, &dest, "a", label("p1", "partners", Some(true)), 100).unwrap();
        put_in(&b, &dest, "b", label("p1", "group", Some(true)), 100).unwrap();
        // The later of two writes to the same category wins.
        put_in(&a, &dest, "a", label("p2", "l-1", Some(true)), 300).unwrap();
        put_in(&b, &dest, "b", label("p2", "l-1", Some(false)), 200).unwrap();
        let view = open_in(&a, &dest, "a");
        assert_eq!(view.labels["p1"]["partners"], json!(true));
        assert_eq!(view.labels["p1"]["group"], json!(true));
        assert_eq!(view.labels["p2"]["l-1"], json!(true));
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn tombstone_beats_older_value_elsewhere() {
        let dest = scratch("tomb");
        let (a, b) = (Events::default(), Events::default());
        put_in(&a, &dest, "a", label("p1", "partners", Some(true)), 100).unwrap();
        put_in(&b, &dest, "b", label("p1", "partners", None), 200).unwrap();
        assert!(!open_in(&a, &dest, "a").labels.contains_key("p1"));
        let cat = |v: Option<Value>| EventDelta {
            categories: HashMap::from([("c1".to_string(), v)]),
            ..Default::default()
        };
        put_in(&a, &dest, "a", cat(Some(json!({"name": "Kowalski"}))), 100).unwrap();
        put_in(&b, &dest, "b", cat(None), 150).unwrap();
        assert!(open_in(&a, &dest, "a").categories.is_empty());
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn corrections_per_category_and_photo_latest_wins_and_clear() {
        let dest = scratch("adjust");
        let (a, b) = (Events::default(), Events::default());
        let delta = |cat: Option<Value>, photo: Option<Value>| EventDelta {
            adjust: HashMap::from([("c1".to_string(), cat)]),
            photo_adjust: HashMap::from([("p1".to_string(), photo)]),
            ..Default::default()
        };
        put_in(&a, &dest, "a", delta(Some(json!({"ev": 0.5})), Some(json!({"angle": 1.2}))), 100).unwrap();
        put_in(&b, &dest, "b", delta(Some(json!({"ev": -0.3})), None), 200).unwrap();
        let view = open_in(&a, &dest, "a");
        assert_eq!(view.adjust["c1"]["ev"], json!(-0.3));
        assert!(view.photo_adjust.is_empty());
        let saved = std::fs::read_to_string(own_path(&dest, "b")).unwrap();
        assert!(saved.contains("\"photoAdjust\""));
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn categories_clocks_and_date_latest_wins() {
        let dest = scratch("lww");
        let (a, b) = (Events::default(), Events::default());
        let delta = |name: &str, offset: i64, date: &str| EventDelta {
            event: HashMap::from([("date".to_string(), Some(json!(date)))]),
            categories: HashMap::from([("c1".to_string(), Some(json!({ "name": name })))]),
            clocks: HashMap::from([("ILCE-6000".to_string(), Some(json!({ "offsetSec": offset })))]),
            ..Default::default()
        };
        put_in(&a, &dest, "a", delta("Kowalski", 3600, "2026-10-13"), 100).unwrap();
        put_in(&b, &dest, "b", delta("Nowak", -60, "2026-10-14"), 200).unwrap();
        let view = open_in(&a, &dest, "a");
        assert_eq!(view.categories["c1"]["name"], json!("Nowak"));
        assert_eq!(view.clocks["ILCE-6000"]["offsetSec"], json!(-60));
        assert_eq!(view.event["date"], json!("2026-10-14"));
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn change_made_after_seeing_a_value_wins_over_a_fast_clock() {
        let dest = scratch("seen");
        let (a, b) = (Events::default(), Events::default());
        // B's clock runs far ahead.
        put_in(&b, &dest, "b", label("p1", "group", Some(true)), 10_000).unwrap();
        // A opens the destination, sees it and takes the label off.
        open_in(&a, &dest, "a");
        put_in(&a, &dest, "a", label("p1", "group", None), 500).unwrap();
        assert!(!open_in(&b, &dest, "b").labels.contains_key("p1"));
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn sections_of_later_versions_survive_a_rewrite() {
        let dest = scratch("future");
        let own = own_path(&dest, "a");
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(&own, r#"{"version":2,"corrections":{"c1":{"v":{"ev":0.3},"ts":5}}}"#).unwrap();
        let a = Events::default();
        open_in(&a, &dest, "a");
        put_in(&a, &dest, "a", label("p1", "group", Some(true)), 10).unwrap();
        let back: Value = read_json(&own).unwrap();
        assert_eq!(back["corrections"]["c1"]["v"]["ev"], json!(0.3));
        assert_eq!(back["labels"]["p1"]["group"]["v"], json!(true));
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn corrupted_own_file_is_set_aside() {
        let dest = scratch("corrupt");
        let own = own_path(&dest, "a");
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(&own, "{ half a file").unwrap();
        let a = Events::default();
        assert!(open_in(&a, &dest, "a").labels.is_empty());
        assert!(own.with_extension("json.bad").exists());
        put_in(&a, &dest, "a", label("p1", "group", Some(true)), 10).unwrap();
        assert!(read_json::<Value>(&own).is_ok());
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn a_change_that_failed_is_not_saved_later() {
        let dest = scratch("failed");
        let a = Events::default();
        put_in(&a, &dest, "a", label("y", "group", Some(true)), 100).unwrap();
        // A file where `.fotocull/` goes: nothing can be written.
        let meta = PathBuf::from(&dest).join(crate::manifest::META_DIR);
        std::fs::rename(&meta, meta.with_extension("away")).unwrap();
        std::fs::write(&meta, "").unwrap();
        assert!(put_in(&a, &dest, "a", label("x", "group", Some(true)), 200).is_err());
        std::fs::remove_file(&meta).unwrap();
        std::fs::rename(meta.with_extension("away"), &meta).unwrap();
        put_in(&a, &dest, "a", label("z", "group", Some(true)), 300).unwrap();
        let labels = open_in(&Events::default(), &dest, "a").labels;
        assert!(labels.contains_key("y") && labels.contains_key("z") && !labels.contains_key("x"));
        std::fs::remove_dir_all(dest).unwrap();
    }
}
