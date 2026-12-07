//! Cancellation of long jobs (scan, indexing, copy). The frontend names each
//! job with an id; `cancel_job` flips that job's flag and the job's loop stops
//! at its next check. Ids keep a late cancel from hitting the next job.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The error a cancelled job returns. The frontend treats it as "stopped by
/// the user", not as a failure.
pub const CANCELLED: &str = "cancelled";

/// A job's cancel flag, checked by its loop.
#[derive(Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);

impl CancelToken {
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }

    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    /// `Err(CANCELLED)` once cancelled, for `?` in loops.
    pub fn check(&self) -> Result<(), String> {
        if self.is_cancelled() {
            Err(CANCELLED.to_string())
        } else {
            Ok(())
        }
    }
}

/// Running jobs by id (Tauri managed state).
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, CancelToken>>);

impl Jobs {
    /// Register a job and get its token. A reused id gets a fresh token.
    pub fn start(&self, id: &str) -> CancelToken {
        let token = CancelToken::default();
        self.lock().insert(id.to_string(), token.clone());
        token
    }

    /// The job is over; a later cancel of its id does nothing.
    pub fn finish(&self, id: &str) {
        self.lock().remove(id);
    }

    /// Cancel a running job. Unknown ids (already finished) are ignored.
    pub fn cancel(&self, id: &str) -> bool {
        match self.lock().get(id) {
            Some(token) => {
                token.cancel();
                true
            }
            None => false,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, CancelToken>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Stop a running job (scan, indexing or copy) by its id.
#[tauri::command]
pub fn cancel_job(jobs: tauri::State<'_, Jobs>, job_id: String) -> bool {
    jobs.cancel(&job_id)
}

/// Lets progress events through at most every `every`, so a fast loop doesn't
/// flood the webview. The last event of a job should bypass it.
pub struct Throttle {
    every: Duration,
    last: Option<Instant>,
}

impl Throttle {
    pub fn new(every: Duration) -> Self {
        Self { every, last: None }
    }

    pub fn ready(&mut self) -> bool {
        let now = Instant::now();
        match self.last {
            Some(t) if now.duration_since(t) < self.every => false,
            _ => {
                self.last = Some(now);
                true
            }
        }
    }
}

/// Progress events are throttled to about this often.
pub const PROGRESS_EVERY: Duration = Duration::from_millis(100);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_cancels_only_running_jobs() {
        let jobs = Jobs::default();
        let token = jobs.start("a");
        assert!(!token.is_cancelled());
        assert!(!jobs.cancel("unknown"));
        assert!(jobs.cancel("a"));
        assert!(token.is_cancelled());
        assert_eq!(token.check(), Err(CANCELLED.to_string()));
        jobs.finish("a");
        assert!(!jobs.cancel("a"), "finished job can't be cancelled");
        // A reused id starts clean.
        assert!(!jobs.start("a").is_cancelled());
    }

    #[test]
    fn throttle_lets_the_first_event_through() {
        let mut t = Throttle::new(Duration::from_secs(60));
        assert!(t.ready());
        assert!(!t.ready());
    }
}
