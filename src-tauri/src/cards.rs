//! Finds connected camera cards, so the start screen can offer one without a
//! folder picker. Never writes files.
//!
//! A card is a volume on a removable or external drive with `DCIM` or
//! `PRIVATE/M4ROOT` at its root. Which drives count is decided per platform
//! from what the system already knows. A volume is read once and the answer
//! kept until its medium changes: a poll every couple of seconds must not keep
//! an external disk spinning. One that can't be read (locked, unformatted) is
//! tried a few times more, then left alone the same way.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;

#[cfg(windows)]
#[path = "cards/windows.rs"]
mod system;
#[cfg(target_os = "macos")]
#[path = "cards/macos.rs"]
mod system;
#[cfg(not(any(windows, target_os = "macos")))]
#[path = "cards/linux.rs"]
mod system;

const TIMES: Times = Times {
    wait: Duration::from_millis(1500),
    recheck: Duration::from_secs(5),
    retry: Duration::from_secs(2),
};
/// Reads of a volume that keeps failing.
const ATTEMPTS: u32 = 4;

struct Times {
    /// How long one call waits for drives that are slow to answer.
    wait: Duration,
    /// After a pause this long between calls every volume is read again: a
    /// card may have been changed while nobody was looking, and the new one
    /// can get the volume id and medium number of the old. Longer than the
    /// 3.5 s between two polls when a drive is slow.
    recheck: Duration,
    /// Before the second read of a volume that failed; doubled each time.
    retry: Duration,
}

/// A connected camera card.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    /// Serial number or UUID of the volume: the same for the same card put in
    /// again. Where there is none, an id that lasts while it is connected.
    pub id: String,
    /// Root of the volume, usable as the source folder.
    pub path: String,
    /// Volume label, if it has one.
    pub label: Option<String>,
}

/// The cards found by one call.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    /// Ordered by path.
    pub cards: Vec<Card>,
    /// A drive has not answered yet, so there may be more.
    pub busy: bool,
}

/// What a volume says about itself; nothing for what it does not have.
#[derive(Default, Debug, PartialEq)]
struct Identity {
    id: Option<String>,
    label: Option<String>,
}

/// A volume that may be a card, as listed without asking the drive.
#[derive(Clone, Debug, PartialEq)]
struct Volume {
    path: PathBuf,
    /// The same as long as the volume (on Windows the reader) is connected.
    id: String,
}

/// What is known about one volume.
#[derive(Default)]
struct Slot {
    /// A thread is asking the drive.
    running: bool,
    medium: Option<u32>,
    card: Option<Card>,
    failures: u32,
    /// When to read the volume; nothing once there is an answer to keep.
    read_at: Option<Instant>,
}

#[derive(Default)]
struct State {
    listing: bool,
    asked_at: Option<SystemTime>,
    volumes: Vec<Volume>,
    /// By volume id.
    slots: HashMap<String, Slot>,
}

impl State {
    fn busy(&self) -> bool {
        self.listing || self.volumes.iter().any(|v| self.slots.get(&v.id).is_some_and(|s| s.running))
    }

    fn cards(&self) -> Vec<Card> {
        self.volumes.iter().filter_map(|v| self.slots.get(&v.id)?.card.clone()).collect()
    }
}

/// Lists volumes and asks drives on threads of its own: at most one listing
/// and one thread per volume at a time, however often it is called. A drive
/// that hangs holds up its own thread only, and the others are still reported.
struct Finder<L, M, R> {
    /// Volumes that may be cards.
    list: L,
    /// The number of the medium in a drive, nothing if there is none to read,
    /// an error if the drive did not say.
    medium: M,
    /// A card, or not one.
    read: R,
    times: Times,
    /// The time of day: `Instant` stands still while a Mac or Linux sleeps.
    clock: fn() -> SystemTime,
    state: Mutex<State>,
    changed: Condvar,
}

impl<L, M, R> Finder<L, M, R>
where
    L: Fn() -> Vec<Volume> + Send + Sync + 'static,
    M: Fn(&Volume) -> io::Result<Option<u32>> + Send + Sync + 'static,
    R: Fn(&Volume, u32) -> io::Result<Option<Card>> + Send + Sync + 'static,
{
    fn new(list: L, medium: M, read: R, times: Times, clock: fn() -> SystemTime) -> Arc<Self> {
        Arc::new(Self { list, medium, read, times, clock, state: Mutex::default(), changed: Condvar::new() })
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The cards connected now, by path. Returns within `times.wait`; what
    /// has not answered by then is left for a later call.
    fn find(self: &Arc<Self>) -> Found {
        let mut state = self.lock();
        let time = (self.clock)();
        let last = state.asked_at.replace(time);
        // A clock set back says nothing about the pause.
        if last.is_some_and(|t| time.duration_since(t).map_or(true, |pause| pause > self.times.recheck)) {
            let now = Instant::now();
            // What was found stays until the new answer.
            for slot in state.slots.values_mut() {
                slot.failures = 0;
                slot.read_at = Some(now);
            }
        }
        if !state.listing {
            let finder = Arc::clone(self);
            state.listing = spawn(move || finder.refresh());
        }
        let (state, _) = self
            .changed
            .wait_timeout_while(state, self.times.wait, |s| s.busy())
            .unwrap_or_else(|e| e.into_inner());
        Found { cards: state.cards(), busy: state.busy() }
    }

    fn refresh(self: &Arc<Self>) {
        let mut volumes = (self.list)();
        volumes.sort_by(|a, b| a.path.cmp(&b.path));

        let mut state = self.lock();
        state.slots.retain(|id, slot| {
            let gone = !volumes.iter().any(|v| v.id == *id);
            if gone {
                // Its thread may still hang; what that one finds is no use.
                slot.card = None;
                slot.medium = None;
            }
            !gone || slot.running
        });
        for volume in &volumes {
            let slot = state.slots.entry(volume.id.clone()).or_default();
            if !slot.running {
                let (finder, volume) = (Arc::clone(self), volume.clone());
                slot.running = spawn(move || finder.check(&volume));
            }
        }
        state.volumes = volumes;
        state.listing = false;
        self.changed.notify_all();
    }

    /// Ask one drive for its medium, and read that if it is new or due.
    fn check(&self, volume: &Volume) {
        let answer = (self.medium)(volume);
        let mut due = None;
        self.update(volume, |slot| {
            // Not known: what was found stays, and the next call asks again.
            let Ok(medium) = answer else {
                slot.running = false;
                return;
            };
            if slot.medium != medium {
                *slot = Slot { running: true, medium, read_at: Some(Instant::now()), ..Slot::default() };
            }
            due = medium.filter(|_| slot.read_at.is_some_and(|t| t <= Instant::now()));
            if due.is_some() {
                slot.read_at = None;
            } else {
                slot.running = false;
            }
        });
        let Some(medium) = due else {
            return;
        };
        let result = (self.read)(volume, medium);
        self.update(volume, |slot| {
            slot.running = false;
            if slot.medium != Some(medium) {
                return;
            }
            match result {
                Ok(card) => {
                    slot.card = card;
                    slot.failures = 0;
                }
                Err(_) => {
                    slot.failures += 1;
                    // One failed read does not take away a card that was there.
                    if slot.failures > 1 {
                        slot.card = None;
                    }
                    if slot.read_at.is_none() && slot.failures < ATTEMPTS {
                        slot.read_at = Some(Instant::now() + self.times.retry * (1 << (slot.failures - 1)));
                    }
                }
            }
        });
    }

    fn update(&self, volume: &Volume, change: impl FnOnce(&mut Slot)) {
        // The slot of a running thread is never removed.
        if let Some(slot) = self.lock().slots.get_mut(&volume.id) {
            change(slot);
        }
        self.changed.notify_all();
    }
}

/// Run on a new thread; false if the system has none to give.
fn spawn(work: impl FnOnce() + Send + 'static) -> bool {
    let quiet = || {
        system::no_dialogs();
        work();
    };
    std::thread::Builder::new().name("cards".into()).spawn(quiet).is_ok()
}

/// Read the root of a volume: a card if it has camera folders.
fn read_card(volume: &Volume, medium: u32) -> io::Result<Option<Card>> {
    if !has_camera_folder(&volume.path)? {
        return Ok(None);
    }
    let identity = match stand_ins() {
        Some(_) => Identity { id: None, label: volume.path.file_name().map(|n| n.to_string_lossy().into_owned()) },
        None => system::identity(&volume.path)?,
    };
    Ok(card(volume, medium, identity))
}

/// Nothing for a path that is not Unicode: it could not come back as the source.
fn card(volume: &Volume, medium: u32, identity: Identity) -> Option<Card> {
    let text = |s: Option<String>| s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    Some(Card {
        id: text(identity.id).unwrap_or_else(|| format!("{} {medium}", volume.id)),
        path: volume.path.to_str()?.to_string(),
        label: text(identity.label),
    })
}

/// `DCIM` or `PRIVATE/M4ROOT` (Sony video) in any case. An error means the
/// answer is not known.
fn has_camera_folder(root: &Path) -> io::Result<bool> {
    let mut failed = None;
    for entry in std::fs::read_dir(root)? {
        let entry = entry?;
        let name = entry.file_name();
        let found = if name.eq_ignore_ascii_case("DCIM") {
            is_folder(&entry.path())
        } else if name.eq_ignore_ascii_case("PRIVATE") {
            has_folder(&entry.path(), "M4ROOT")
        } else {
            continue;
        };
        match found {
            Ok(true) => return Ok(true),
            Ok(false) => {}
            // The other one may still be there.
            Err(e) => failed = Some(e),
        }
    }
    failed.map_or(Ok(false), Err)
}

fn has_folder(dir: &Path, name: &str) -> io::Result<bool> {
    if !is_folder(dir)? {
        return Ok(false);
    }
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_name().eq_ignore_ascii_case(name) && is_folder(&entry.path())? {
            return Ok(true);
        }
    }
    Ok(false)
}

fn is_folder(path: &Path) -> io::Result<bool> {
    match path.metadata() {
        Ok(meta) => Ok(meta.is_dir()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

/// Debug builds only: folders in `FOTOCULL_CARDS` (separated like `PATH`)
/// pass for volumes where no real card can be connected.
fn stand_ins() -> Option<Vec<Volume>> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var_os("FOTOCULL_CARDS").map(|paths| folders(&paths))
}

fn folders(paths: &std::ffi::OsStr) -> Vec<Volume> {
    std::env::split_paths(paths)
        .filter(|path| path.is_dir())
        .map(|path| Volume { id: path.to_string_lossy().into_owned(), path })
        .collect()
}

fn volumes() -> Vec<Volume> {
    stand_ins().unwrap_or_else(system::volumes)
}

fn medium(volume: &Volume) -> io::Result<Option<u32>> {
    match stand_ins() {
        Some(_) => Ok(Some(0)),
        None => system::medium(&volume.path),
    }
}

type SystemFinder =
    Finder<fn() -> Vec<Volume>, fn(&Volume) -> io::Result<Option<u32>>, fn(&Volume, u32) -> io::Result<Option<Card>>>;

static FINDER: LazyLock<Arc<SystemFinder>> =
    LazyLock::new(|| Finder::new(volumes, medium, read_card, TIMES, SystemTime::now));

/// The camera cards connected now. Made to be polled: takes
/// at most about 1.5 s, and calls that overlap share the same work.
#[tauri::command]
pub async fn find_cards() -> Result<Found, String> {
    tauri::async_runtime::spawn_blocking(|| FINDER.find()).await.map_err(|e| format!("Card search aborted: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::mpsc;

    const LONG: Duration = Duration::from_secs(20);
    const SHORT: Duration = Duration::from_millis(500);
    const PATIENT: Times = Times { wait: LONG, recheck: LONG, retry: LONG };

    fn temp(name: &str, folders: &[&str]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fotocull-cards-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for folder in folders {
            std::fs::create_dir_all(dir.join(folder)).unwrap();
        }
        dir
    }

    fn volume(path: impl Into<PathBuf>) -> Volume {
        let path = path.into();
        Volume { id: path.display().to_string(), path }
    }

    fn plain(volume: &Volume, medium: u32) -> io::Result<Option<Card>> {
        Ok(card(volume, medium, Identity::default()))
    }

    fn present(_: &Volume) -> io::Result<Option<u32>> {
        Ok(Some(0))
    }

    fn paths(cards: &[Card]) -> Vec<&str> {
        cards.iter().map(|c| c.path.as_str()).collect()
    }

    /// A call that hangs until the sender is dropped.
    fn gate() -> (mpsc::Sender<()>, impl Fn() + Send + Sync) {
        let (open, closed) = mpsc::channel::<()>();
        let closed = Mutex::new(closed);
        (open, move || {
            let _ = closed.lock().unwrap().recv();
        })
    }

    #[test]
    fn camera_folders_in_any_case() {
        for (i, (folders, expected)) in [
            (&["DCIM"][..], true),
            (&["dcim/100MSDCF"], true),
            (&["Private/m4root"], true),
            (&["PRIVATE/AVCHD"], false),
            (&["photos/DCIM", "M4ROOT"], false),
            (&[], false),
        ]
        .into_iter()
        .enumerate()
        {
            let dir = temp(&format!("case{i}"), folders);
            assert_eq!(has_camera_folder(&dir).unwrap(), expected, "{folders:?}");
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn camera_folder_must_be_a_folder() {
        let dir = temp("file", &["PRIVATE"]);
        std::fs::write(dir.join("DCIM"), b"x").unwrap();
        std::fs::write(dir.join("PRIVATE/M4ROOT"), b"x").unwrap();
        assert!(!has_camera_folder(&dir).unwrap());
        std::fs::remove_dir_all(dir.join("PRIVATE")).unwrap();
        std::fs::write(dir.join("PRIVATE"), b"x").unwrap();
        assert!(!has_camera_folder(&dir).unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(has_camera_folder(&dir).is_err());
    }

    /// A link to itself can't be followed, whoever runs the test.
    #[cfg(unix)]
    #[test]
    fn unreadable_folder_is_an_error() {
        let dir = temp("loop", &["PRIVATE"]);
        std::os::unix::fs::symlink(dir.join("DCIM"), dir.join("DCIM")).unwrap();
        assert!(has_camera_folder(&dir).is_err());
        // Unless the other folder settles it.
        std::fs::create_dir(dir.join("PRIVATE/M4ROOT")).unwrap();
        assert!(has_camera_folder(&dir).unwrap());
        std::fs::remove_file(dir.join("DCIM")).unwrap();
        std::fs::remove_dir(dir.join("PRIVATE/M4ROOT")).unwrap();
        std::os::unix::fs::symlink(dir.join("PRIVATE/M4ROOT"), dir.join("PRIVATE/M4ROOT")).unwrap();
        assert!(has_camera_folder(&dir).is_err());
        // A link to nothing is plainly not there.
        std::fs::remove_file(dir.join("PRIVATE/M4ROOT")).unwrap();
        std::os::unix::fs::symlink(dir.join("gone"), dir.join("DCIM")).unwrap();
        assert!(!has_camera_folder(&dir).unwrap());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn card_identity() {
        let of = |id: Option<&str>, label: Option<&str>| {
            card(&volume("/a"), 3, Identity { id: id.map(Into::into), label: label.map(Into::into) }).unwrap()
        };
        let named = of(Some("1A2B-3C4D"), Some(" SONY "));
        assert_eq!((named.id.as_str(), named.label.as_deref()), ("1A2B-3C4D", Some("SONY")));
        let bare = of(None, Some("  "));
        assert_eq!((bare.id.as_str(), bare.label), ("/a 3", None));
        assert_eq!(serde_json::to_string(&of(Some("X"), None)).unwrap(), r#"{"id":"X","path":"/a","label":null}"#);
    }

    #[test]
    fn two_cards_in_path_order_with_real_folders() {
        let (a, b, other) = (temp("two-a", &["DCIM"]), temp("two-b", &["dcim"]), temp("two-c", &["music"]));
        let list = vec![volume(&b), volume(&other), volume(&a)];
        // These are no volumes, so the system is not asked who they are.
        let read = |v: &Volume, medium| match has_camera_folder(&v.path)? {
            true => plain(v, medium),
            false => Ok(None),
        };
        let finder = Finder::new(move || list.clone(), present, read, PATIENT, SystemTime::now);
        let expected = [a.to_str().unwrap(), b.to_str().unwrap()];
        assert_eq!(paths(&finder.find().cards), expected);
        assert_eq!(paths(&finder.find().cards), expected);
        for dir in [a, b, other] {
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn no_volumes() {
        assert!(Finder::new(Vec::new, present, plain, PATIENT, SystemTime::now).find().cards.is_empty());
    }

    #[test]
    fn a_volume_is_read_once_until_it_changes() {
        let reads = Arc::new(AtomicU32::new(0));
        // 0 is an empty reader.
        let inserted = Arc::new(AtomicU32::new(1));
        let listed = Arc::new(Mutex::new(vec![volume("/a")]));
        let (count, number, list) = (reads.clone(), inserted.clone(), listed.clone());
        let finder = Finder::new(
            move || list.lock().unwrap().clone(),
            move |_: &Volume| Ok(Some(number.load(Ordering::SeqCst)).filter(|n| *n > 0)),
            move |v: &Volume, medium| {
                count.fetch_add(1, Ordering::SeqCst);
                plain(v, medium)
            },
            PATIENT,
            SystemTime::now,
        );
        assert_eq!(finder.find().cards[0].id, "/a 1");
        assert_eq!(finder.find().cards[0].id, "/a 1");
        assert_eq!(reads.load(Ordering::SeqCst), 1);

        // Another card in the same reader, then none.
        inserted.store(2, Ordering::SeqCst);
        assert_eq!(finder.find().cards[0].id, "/a 2");
        inserted.store(0, Ordering::SeqCst);
        assert!(finder.find().cards.is_empty());
        assert_eq!(reads.load(Ordering::SeqCst), 2);
        inserted.store(2, Ordering::SeqCst);
        assert_eq!(finder.find().cards.len(), 1);
        assert_eq!(reads.load(Ordering::SeqCst), 3);

        // The reader itself taken out, then put back.
        let volumes = std::mem::take(&mut *listed.lock().unwrap());
        assert!(finder.find().cards.is_empty());
        *listed.lock().unwrap() = volumes;
        assert_eq!(finder.find().cards.len(), 1);
        assert_eq!(reads.load(Ordering::SeqCst), 4);
    }

    #[test]
    fn a_volume_that_keeps_failing_is_left_alone() {
        let reads = Arc::new(AtomicU32::new(0));
        let inserted = Arc::new(AtomicU32::new(1));
        let (count, number) = (reads.clone(), inserted.clone());
        let finder = Finder::new(
            || vec![volume("/a")],
            move |_: &Volume| Ok(Some(number.load(Ordering::SeqCst))),
            move |_: &Volume, _| {
                count.fetch_add(1, Ordering::SeqCst);
                Err(io::Error::other("locked"))
            },
            Times { retry: Duration::from_millis(20), ..PATIENT },
            SystemTime::now,
        );
        // 20 + 40 + 80 ms between the reads.
        let start = Instant::now();
        while reads.load(Ordering::SeqCst) < ATTEMPTS && start.elapsed() < LONG {
            assert!(finder.find().cards.is_empty());
        }
        assert!(start.elapsed() >= Duration::from_millis(140));
        std::thread::sleep(SHORT);
        finder.find();
        assert_eq!(reads.load(Ordering::SeqCst), ATTEMPTS);

        inserted.store(2, Ordering::SeqCst);
        finder.find();
        assert_eq!(reads.load(Ordering::SeqCst), ATTEMPTS + 1);
    }

    #[test]
    fn a_failed_read_is_not_repeated_at_once() {
        let reads = Arc::new(AtomicU32::new(0));
        let count = reads.clone();
        let read = move |_: &Volume, _| {
            count.fetch_add(1, Ordering::SeqCst);
            Err(io::Error::other("not ready"))
        };
        let finder = Finder::new(|| vec![volume("/a")], present, read, PATIENT, SystemTime::now);
        finder.find();
        finder.find();
        assert_eq!(reads.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn a_card_stays_while_it_is_read_again() {
        let (open, wait) = gate();
        let reads = Arc::new(AtomicU32::new(0));
        let count = reads.clone();
        let read = move |v: &Volume, medium| {
            if count.fetch_add(1, Ordering::SeqCst) > 0 {
                wait();
                return Ok(None);
            }
            plain(v, medium)
        };
        let finder = Finder::new(
            || vec![volume("/a")],
            present,
            read,
            Times { wait: SHORT, recheck: SHORT, retry: LONG },
            SystemTime::now,
        );
        assert_eq!(finder.find().cards.len(), 1);
        std::thread::sleep(SHORT * 2);
        assert_eq!(finder.find().cards.len(), 1);
        assert_eq!(reads.load(Ordering::SeqCst), 2);

        // It turns out to be no card any more.
        drop(open);
        let start = Instant::now();
        while !finder.find().cards.is_empty() && start.elapsed() < LONG {}
        assert!(finder.find().cards.is_empty());
    }

    #[test]
    fn a_card_survives_one_failed_read() {
        let reads = Arc::new(AtomicU32::new(0));
        let count = reads.clone();
        let read = move |v: &Volume, medium| match count.fetch_add(1, Ordering::SeqCst) {
            0 => plain(v, medium),
            _ => Err(io::Error::other("not ready")),
        };
        let times = Times { wait: LONG, recheck: SHORT * 2, retry: Duration::ZERO };
        let finder = Finder::new(|| vec![volume("/a")], present, read, times, SystemTime::now);
        assert_eq!(finder.find().cards.len(), 1);
        std::thread::sleep(SHORT * 3);
        assert_eq!(finder.find().cards.len(), 1);
        assert_eq!(reads.load(Ordering::SeqCst), 2);
        assert!(finder.find().cards.is_empty());
        assert_eq!(reads.load(Ordering::SeqCst), 3);
    }

    #[test]
    fn a_hanging_drive_does_not_hide_the_others() {
        // Hangs when asked for its medium, or when read.
        for in_medium in [true, false] {
            let (open, wait) = gate();
            let asked = Arc::new(AtomicU32::new(0));
            let count = asked.clone();
            let hang = Arc::new(move |v: &Volume, here: bool| {
                if here && v.path == Path::new("/a") {
                    count.fetch_add(1, Ordering::SeqCst);
                    wait();
                }
            });
            let hang_read = hang.clone();
            let finder = Finder::new(
                || vec![volume("/a"), volume("/b")],
                move |v: &Volume| {
                    hang(v, in_medium);
                    Ok(Some(0))
                },
                move |v: &Volume, medium| {
                    hang_read(v, !in_medium);
                    plain(v, medium)
                },
                Times { wait: SHORT, ..PATIENT },
                SystemTime::now,
            );
            assert_eq!(paths(&finder.find().cards), ["/b"]);
            assert_eq!(paths(&finder.find().cards), ["/b"]);
            assert_eq!(asked.load(Ordering::SeqCst), 1);

            drop(open);
            let start = Instant::now();
            while finder.find().cards.len() < 2 && start.elapsed() < LONG {}
            assert_eq!(paths(&finder.find().cards), ["/a", "/b"]);
        }
    }

    #[test]
    fn a_drive_pulled_while_it_hangs_leaves_nothing() {
        let (open, wait) = gate();
        let listed = Arc::new(Mutex::new(vec![volume("/a")]));
        let list = listed.clone();
        let read = move |v: &Volume, medium| {
            wait();
            plain(v, medium)
        };
        let times = Times { wait: SHORT, ..PATIENT };
        let finder = Finder::new(move || list.lock().unwrap().clone(), present, read, times, SystemTime::now);
        assert!(finder.find().cards.is_empty());
        listed.lock().unwrap().clear();
        assert!(finder.find().cards.is_empty());
        drop(open);
        let start = Instant::now();
        while !finder.lock().slots.is_empty() && start.elapsed() < LONG {
            assert!(finder.find().cards.is_empty());
        }
        assert!(finder.lock().slots.is_empty());
    }

    #[test]
    fn a_hanging_list_is_not_started_twice() {
        let (open, wait) = gate();
        let lists = Arc::new(AtomicU32::new(0));
        let count = lists.clone();
        let list = move || {
            count.fetch_add(1, Ordering::SeqCst);
            wait();
            vec![volume("/a")]
        };
        let finder = Finder::new(list, present, plain, Times { wait: SHORT, ..PATIENT }, SystemTime::now);
        let calls: Vec<_> = (0..4)
            .map(|_| {
                let finder = finder.clone();
                std::thread::spawn(move || finder.find())
            })
            .collect();
        for call in calls {
            assert!(call.join().unwrap().cards.is_empty());
        }
        assert!(finder.find().cards.is_empty());
        assert_eq!(lists.load(Ordering::SeqCst), 1);
        drop(open);
        let start = Instant::now();
        while finder.find().cards.is_empty() && start.elapsed() < LONG {}
        assert_eq!(paths(&finder.find().cards), ["/a"]);
    }

    #[test]
    fn busy_until_every_drive_answered() {
        let (open, wait) = gate();
        let read = move |v: &Volume, medium| {
            wait();
            plain(v, medium)
        };
        let times = Times { wait: SHORT, ..PATIENT };
        let finder = Finder::new(|| vec![volume("/a")], present, read, times, SystemTime::now);
        assert_eq!(finder.find(), Found { cards: Vec::new(), busy: true });
        drop(open);
        let start = Instant::now();
        while finder.find().busy && start.elapsed() < LONG {}
        let found = finder.find();
        assert_eq!((found.cards.len(), found.busy), (1, false));
        assert_eq!(serde_json::to_string(&Found { cards: Vec::new(), busy: true }).unwrap(), r#"{"cards":[],"busy":true}"#);
    }

    #[test]
    fn a_card_swapped_in_a_pause_or_sleep_is_noticed() {
        // The clock of this test only, in seconds.
        static CLOCK: AtomicU32 = AtomicU32::new(1000);
        let clock = || SystemTime::UNIX_EPOCH + Duration::from_secs(CLOCK.load(Ordering::SeqCst).into());
        let serial = Arc::new(AtomicU32::new(1));
        let inserted = serial.clone();
        // The volume id and the medium stay the same.
        let read = move |v: &Volume, medium| {
            let id = Some(inserted.load(Ordering::SeqCst).to_string());
            Ok(card(v, medium, Identity { id, label: None }))
        };
        let times = Times { recheck: TIMES.recheck, ..PATIENT };
        let finder = Finder::new(|| vec![volume("/a")], present, read, times, clock);
        assert_eq!(finder.find().cards[0].id, "1");

        // A usual gap between two polls: not read again.
        serial.store(2, Ordering::SeqCst);
        CLOCK.fetch_add(4, Ordering::SeqCst);
        assert_eq!(finder.find().cards[0].id, "1");
        CLOCK.fetch_add(6, Ordering::SeqCst);
        assert_eq!(finder.find().cards[0].id, "2");

        // The clock was set back.
        serial.store(3, Ordering::SeqCst);
        CLOCK.fetch_sub(500, Ordering::SeqCst);
        assert_eq!(finder.find().cards[0].id, "3");
    }

    #[test]
    fn a_failed_identity_is_tried_again() {
        let reads = Arc::new(AtomicU32::new(0));
        let count = reads.clone();
        let read = move |v: &Volume, medium| {
            let identity = match count.fetch_add(1, Ordering::SeqCst) {
                0 => Err(io::Error::other("no answer")),
                _ => Ok(Identity { id: Some("1A2B-3C4D".into()), label: None }),
            };
            Ok(card(v, medium, identity?))
        };
        let times = Times { retry: Duration::ZERO, ..PATIENT };
        let finder = Finder::new(|| vec![volume("/a")], present, read, times, SystemTime::now);
        // Never the fallback id in between.
        assert!(finder.find().cards.is_empty());
        assert_eq!(finder.find().cards[0].id, "1A2B-3C4D");
    }

    #[test]
    fn an_unknown_medium_keeps_the_card() {
        // 0 stands for an error.
        let inserted = Arc::new(AtomicU32::new(0));
        let number = inserted.clone();
        let medium = move |_: &Volume| match number.load(Ordering::SeqCst) {
            0 => Err(io::Error::other("medium changed")),
            n => Ok(Some(n)),
        };
        let reads = Arc::new(AtomicU32::new(0));
        let count = reads.clone();
        let read = move |v: &Volume, medium| {
            count.fetch_add(1, Ordering::SeqCst);
            plain(v, medium)
        };
        let finder = Finder::new(|| vec![volume("/a")], medium, read, PATIENT, SystemTime::now);
        assert_eq!(finder.find(), Found { cards: Vec::new(), busy: false });
        for (n, id, times_read) in [(4, "/a 4", 1), (0, "/a 4", 1), (4, "/a 4", 1), (0, "/a 4", 1), (5, "/a 5", 2)] {
            inserted.store(n, Ordering::SeqCst);
            assert_eq!(finder.find().cards[0].id, id);
            assert_eq!(reads.load(Ordering::SeqCst), times_read);
        }
    }

    #[test]
    fn stand_in_folders() {
        let (a, b) = (temp("env-a", &["DCIM"]), temp("env-b", &[]));
        let paths = std::env::join_paths([&b, &a.join("missing"), &a]).unwrap();
        let found: Vec<_> = folders(&paths).into_iter().map(|v| v.path).collect();
        assert_eq!(found, [b.clone(), a.clone()]);
        assert!(folders(std::ffi::OsStr::new("")).is_empty());
        std::fs::remove_dir_all(a).unwrap();
        std::fs::remove_dir_all(b).unwrap();
    }
}
