//! Review decisions, kept in the destination so every computer working on it
//! sees them: `.fotocull/sessions-<machine>.json`, one file per computer, all
//! of them read. A photo rejected on one laptop stays hidden on the others.
//! Per photo the latest decision wins; clearing one writes a tombstone (no
//! kind) that wins over older decisions made elsewhere.

use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::manifest::{shard_files, write_atomic};
use crate::roots::Roots;
use crate::shard::{load_own, locked, now_ms, read_json, PerDest};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Accept,
    Reject,
}

/// A decision as the app uses it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub kind: Kind,
    #[serde(default)]
    pub include_arw: bool,
    #[serde(default)]
    pub new_name: String,
}

/// A decision as stored, with its time; no kind is a tombstone.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Entry {
    kind: Option<Kind>,
    #[serde(default)]
    include_arw: bool,
    #[serde(default)]
    new_name: String,
    /// Milliseconds since 1970.
    ts: u64,
}

impl Entry {
    fn new(decision: Option<Decision>, ts: u64) -> Self {
        match decision {
            Some(d) => Entry { kind: Some(d.kind), include_arw: d.include_arw, new_name: d.new_name, ts },
            None => Entry { kind: None, include_arw: false, new_name: String::new(), ts },
        }
    }

    fn decision(&self) -> Option<Decision> {
        self.kind.map(|kind| Decision {
            kind,
            include_arw: self.include_arw,
            new_name: self.new_name.clone(),
        })
    }
}

/// One computer's file.
#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Shard {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    photos: HashMap<String, Entry>,
    #[serde(default)]
    videos: HashMap<String, Entry>,
    /// Names given to renamed photos, for autocomplete.
    #[serde(default)]
    names: Vec<String>,
}

/// What every computer decided, merged.
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionView {
    pub photos: HashMap<String, Decision>,
    pub videos: HashMap<String, Decision>,
    pub names: Vec<String>,
    /// Other computers that have used this destination.
    pub other_computers: usize,
}

/// Changes since the last save: a decision, or `None` to clear one.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionDelta {
    #[serde(default)]
    pub photos: HashMap<String, Option<Decision>>,
    #[serde(default)]
    pub videos: HashMap<String, Option<Decision>>,
    #[serde(default)]
    pub names: Vec<String>,
}

/// The session record of versions before 1.4, kept per destination in the
/// app's own `sessions.json`. Imported once into this computer's file.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LegacyRecord {
    #[serde(default)]
    pub reviewed: HashMap<String, Decision>,
    #[serde(default)]
    pub videos_reviewed: HashMap<String, Decision>,
    #[serde(default)]
    pub names: Vec<String>,
}

fn own_path(dest_dir: &str, machine: &str) -> PathBuf {
    crate::shard::own_path(dest_dir, "sessions", machine)
}

fn read_shard(path: &Path) -> Result<Shard, String> {
    read_json(path)
}

/// Latest entry per hash across shards (ties go to the later shard), with
/// tombstones dropped.
fn merge(shards: &[Shard]) -> SessionView {
    fn latest<'a>(
        maps: impl Iterator<Item = &'a HashMap<String, Entry>>,
    ) -> HashMap<String, Decision> {
        let mut best: HashMap<&str, &Entry> = HashMap::new();
        for map in maps {
            for (hash, entry) in map {
                match best.get(hash.as_str()) {
                    Some(have) if have.ts > entry.ts => {}
                    _ => {
                        best.insert(hash, entry);
                    }
                }
            }
        }
        best.into_iter()
            .filter_map(|(h, e)| e.decision().map(|d| (h.to_string(), d)))
            .collect()
    }
    let names: BTreeSet<&String> = shards.iter().flat_map(|s| &s.names).collect();
    SessionView {
        photos: latest(shards.iter().map(|s| &s.photos)),
        videos: latest(shards.iter().map(|s| &s.videos)),
        names: names.into_iter().cloned().collect(),
        other_computers: 0,
    }
}

/// This computer's file of one destination, kept in memory between saves.
#[derive(Clone)]
pub struct Open {
    dest_dir: String,
    machine: String,
    shard: Shard,
}

impl Open {
    /// Load this computer's file. A corrupted one is set aside (`.bad`) rather
    /// than blocking the destination; the other computers' files still count.
    fn load(dest_dir: &str, machine: &str, legacy: Option<LegacyRecord>) -> Result<Self, String> {
        let existing: Option<Shard> = load_own(&own_path(dest_dir, machine));
        let mut open = Open {
            dest_dir: dest_dir.to_string(),
            machine: machine.to_string(),
            shard: existing.clone().unwrap_or_default(),
        };
        if existing.is_none() {
            if let Some(old) = legacy {
                // Older than anything decided since, on any computer.
                let mut delta = SessionDelta { names: old.names, ..Default::default() };
                delta.photos = old.reviewed.into_iter().map(|(h, d)| (h, Some(d))).collect();
                delta.videos = old.videos_reviewed.into_iter().map(|(h, d)| (h, Some(d))).collect();
                open.apply(delta, 1);
                open.save()?;
            }
        }
        Ok(open)
    }

    fn apply(&mut self, delta: SessionDelta, ts: u64) {
        fn put(map: &mut HashMap<String, Entry>, changes: HashMap<String, Option<Decision>>, ts: u64) {
            for (hash, decision) in changes {
                // Never older than what this computer wrote before (clock moved back).
                let ts = map.get(&hash).map_or(ts, |e| ts.max(e.ts + 1));
                map.insert(hash, Entry::new(decision, ts));
            }
        }
        put(&mut self.shard.photos, delta.photos, ts);
        put(&mut self.shard.videos, delta.videos, ts);
        for name in delta.names {
            if !name.is_empty() && !self.shard.names.contains(&name) {
                self.shard.names.push(name);
            }
        }
    }

    fn save(&mut self) -> Result<(), String> {
        self.shard.version = 1;
        let json = serde_json::to_string_pretty(&self.shard)
            .map_err(|e| format!("Cannot serialize session: {e}"))?;
        write_atomic(&own_path(&self.dest_dir, &self.machine), json.as_bytes())
    }

    /// Every computer's decisions; this computer's from memory.
    fn view(&self) -> SessionView {
        let own = own_path(&self.dest_dir, &self.machine);
        let mut shards: Vec<Shard> = shard_files(&self.dest_dir, "sessions")
            .into_iter()
            .filter(|p| *p != own)
            .filter_map(|p| read_shard(&p).map_err(|e| eprintln!("fotocull: {e}")).ok())
            .collect();
        shards.push(self.shard.clone());
        let mut view = merge(&shards);
        view.other_computers = other_computers(&self.dest_dir, &self.machine);
        view
    }
}

/// Ids of the computers with files in the destination, other than `machine`.
/// A sync client's conflict copy (`sessions-x (1).json`) is the same computer.
fn other_computers(dest_dir: &str, machine: &str) -> usize {
    let ids: BTreeSet<String> = ["sessions-", "manifest-"]
        .iter()
        .flat_map(|prefix| {
            shard_files(dest_dir, prefix).into_iter().filter_map(move |p| {
                let name = p.file_name()?.to_string_lossy().to_string();
                let id = name.strip_prefix(prefix)?.strip_suffix(".json")?;
                Some(id.split(" (").next().unwrap_or(id).to_string())
            })
        })
        .filter(|id| id != machine)
        .collect();
    ids.len()
}

/// Tauri managed state: the open destinations.
pub type Sessions = PerDest<Open>;

fn open_in(state: &Sessions, dest_dir: &str, machine: &str, legacy: Option<LegacyRecord>) -> Result<SessionView, String> {
    let slot = state.slot(dest_dir);
    let mut guard = locked(&slot);
    let open = Open::load(dest_dir, machine, legacy)?;
    let view = open.view();
    *guard = Some(open);
    Ok(view)
}

fn put_in(state: &Sessions, dest_dir: &str, machine: &str, delta: SessionDelta, ts: u64) -> Result<(), String> {
    let slot = state.slot(dest_dir);
    let mut guard = locked(&slot);
    let mut next = match &*guard {
        Some(open) => open.clone(),
        None => Open::load(dest_dir, machine, None)?,
    };
    next.apply(delta, ts);
    next.save()?;
    // Only what was written: a change that failed can be undone before the next
    // save, and must not go along with it.
    *guard = Some(next);
    Ok(())
}

/// Open the destination's review session: every computer's decisions merged.
/// `legacy` is this destination's record from before 1.4, imported once.
#[tauri::command]
pub async fn session_open(
    app: AppHandle,
    dest_dir: String,
    legacy: Option<LegacyRecord>,
) -> Result<SessionView, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Roots>().check_dest(&dest_dir)?;
        open_in(&app.state::<Sessions>(), &dest_dir, crate::machine::id(), legacy)
    })
    .await
    .map_err(|e| format!("Session read aborted: {e}"))?
}

/// Save decisions made since the last save to this computer's file.
#[tauri::command]
pub async fn session_put(
    app: AppHandle,
    dest_dir: String,
    delta: SessionDelta,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Roots>().check_dest(&dest_dir)?;
        put_in(&app.state::<Sessions>(), &dest_dir, crate::machine::id(), delta, now_ms())
    })
    .await
    .map_err(|e| format!("Session save aborted: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> String {
        let dir = std::env::temp_dir().join(format!("fotocull-session-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.to_string_lossy().to_string()
    }

    fn d(kind: Kind) -> Decision {
        Decision { kind, include_arw: false, new_name: String::new() }
    }

    fn delta(hash: &str, decision: Option<Decision>) -> SessionDelta {
        SessionDelta { photos: HashMap::from([(hash.to_string(), decision)]), ..Default::default() }
    }

    #[test]
    fn latest_decision_wins_per_photo() {
        let dest = scratch("lww");
        let (a, b) = (Sessions::default(), Sessions::default());
        put_in(&a, &dest, "a", delta("p1", Some(d(Kind::Reject))), 100).unwrap();
        put_in(&b, &dest, "b", delta("p1", Some(d(Kind::Accept))), 200).unwrap();
        put_in(&a, &dest, "a", delta("p2", Some(d(Kind::Accept))), 300).unwrap();
        put_in(&b, &dest, "b", delta("p2", Some(d(Kind::Reject))), 250).unwrap();
        let view = open_in(&a, &dest, "a", None).unwrap();
        assert_eq!(view.photos["p1"].kind, Kind::Accept);
        assert_eq!(view.photos["p2"].kind, Kind::Accept);
        assert_eq!(view.other_computers, 1);
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn tombstone_beats_older_reject_elsewhere() {
        let dest = scratch("tomb");
        let (a, b) = (Sessions::default(), Sessions::default());
        put_in(&a, &dest, "a", delta("p1", Some(d(Kind::Reject))), 100).unwrap();
        // Restored on laptop B.
        put_in(&b, &dest, "b", delta("p1", None), 200).unwrap();
        assert!(!open_in(&a, &dest, "a", None).unwrap().photos.contains_key("p1"));
        // A newer reject on A wins again.
        put_in(&a, &dest, "a", delta("p1", Some(d(Kind::Reject))), 300).unwrap();
        assert_eq!(open_in(&b, &dest, "b", None).unwrap().photos["p1"].kind, Kind::Reject);
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn names_are_a_union() {
        let dest = scratch("names");
        let (a, b) = (Sessions::default(), Sessions::default());
        let names = |n: &[&str]| SessionDelta {
            names: n.iter().map(|s| s.to_string()).collect(),
            ..Default::default()
        };
        put_in(&a, &dest, "a", names(&["Ania", "Kuba"]), 1).unwrap();
        put_in(&b, &dest, "b", names(&["Kuba", "Ola"]), 1).unwrap();
        assert_eq!(open_in(&a, &dest, "a", None).unwrap().names, ["Ania", "Kuba", "Ola"]);
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn legacy_record_imported_once_and_older_than_anything() {
        let dest = scratch("legacy");
        let (a, b) = (Sessions::default(), Sessions::default());
        put_in(&b, &dest, "b", delta("p2", Some(d(Kind::Accept))), 50).unwrap();
        let legacy = || LegacyRecord {
            reviewed: HashMap::from([
                ("p1".to_string(), d(Kind::Reject)),
                ("p2".to_string(), d(Kind::Reject)),
            ]),
            names: vec!["Ania".into()],
            ..Default::default()
        };
        let view = open_in(&a, &dest, "a", Some(legacy())).unwrap();
        assert_eq!(view.photos["p1"].kind, Kind::Reject);
        assert_eq!(view.photos["p2"].kind, Kind::Accept, "B's decision is newer");
        assert_eq!(view.names, ["Ania"]);
        // Cleared afterwards, then opened again with the same old record: not re-imported.
        put_in(&a, &dest, "a", delta("p1", None), 100).unwrap();
        let view = open_in(&a, &dest, "a", Some(legacy())).unwrap();
        assert!(!view.photos.contains_key("p1"));
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn corrupted_own_file_is_set_aside() {
        let dest = scratch("corrupt");
        let own = own_path(&dest, "a");
        std::fs::create_dir_all(own.parent().unwrap()).unwrap();
        std::fs::write(&own, "{ half a file").unwrap();
        let a = Sessions::default();
        assert!(open_in(&a, &dest, "a", None).unwrap().photos.is_empty());
        assert!(own.with_extension("json.bad").exists());
        put_in(&a, &dest, "a", delta("p1", Some(d(Kind::Reject))), 10).unwrap();
        assert!(read_shard(&own).is_ok());
        std::fs::remove_dir_all(dest).unwrap();
    }

    #[test]
    fn a_change_that_failed_is_not_saved_later() {
        let dest = scratch("failed");
        let a = Sessions::default();
        let put = |hash: &str| put_in(&a, &dest, "a", delta(hash, Some(d(Kind::Reject))), 100);
        // A file where `.fotocull/` goes: nothing can be written.
        let meta = Path::new(&dest).join(crate::manifest::META_DIR);
        std::fs::write(&meta, "").unwrap();
        assert!(put("x").is_err());
        std::fs::remove_file(&meta).unwrap();
        put("y").unwrap();
        // The same with the file already open.
        std::fs::rename(&meta, meta.with_extension("away")).unwrap();
        std::fs::write(&meta, "").unwrap();
        assert!(put("x").is_err());
        std::fs::remove_file(&meta).unwrap();
        std::fs::rename(meta.with_extension("away"), &meta).unwrap();
        put("z").unwrap();
        let photos = open_in(&Sessions::default(), &dest, "a", None).unwrap().photos;
        assert_eq!(photos.keys().collect::<BTreeSet<_>>(), ["y", "z"].map(String::from).iter().collect());
        std::fs::remove_dir_all(dest).unwrap();
    }
}
