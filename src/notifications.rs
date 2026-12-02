//! Window-independent toast ordering and clock. The host owns presentation and event dispatch.

use std::{collections::VecDeque, time::Duration};

const MINIMUM_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ToastVariant {
    #[default]
    Neutral,
    Info,
    Positive,
    Negative,
}

#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Toast {
    pub key: String,
    pub variant: ToastVariant,
    pub message: String,
    pub action_label: String,
    pub close_on_action: bool,
    pub timeout: Duration,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DismissReason {
    CloseButton,
    Action,
    Timeout,
    Programmatic,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Dismissed {
    pub toast: Toast,
    pub reason: DismissReason,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PushError {
    EmptyKey,
    DuplicateKey,
}

struct QueuedToast {
    toast: Toast,
    duration: Option<Duration>,
    remaining: Option<Duration>,
}

/// One host-owned, newest-first queue.
///
/// Call [Self::advance] with elapsed monotonic time before mutating the queue in
/// response to user input or a new message. Present the resulting model and
/// schedule the next call using [Self::next_deadline]. The first clock reading
/// establishes the time origin. Neither the queue nor its clock owns a window.
#[derive(Default)]
pub struct ToastQueue {
    entries: VecDeque<QueuedToast>,
    now: Duration,
    has_clock: bool,
    expanded: bool,
    paused: bool,
}

impl ToastQueue {
    pub fn entries(&self) -> impl ExactSizeIterator<Item = &Toast> + DoubleEndedIterator {
        self.entries.iter().map(|entry| &entry.toast)
    }

    pub fn push(&mut self, toast: Toast) -> Result<(), PushError> {
        if toast.key.is_empty() {
            return Err(PushError::EmptyKey);
        }
        if self
            .entries
            .iter()
            .any(|entry| entry.toast.key == toast.key)
        {
            return Err(PushError::DuplicateKey);
        }
        let duration = (toast.timeout > Duration::ZERO && toast.action_label.is_empty())
            .then(|| toast.timeout.max(MINIMUM_TIMEOUT));
        self.entries.push_front(QueuedToast {
            toast,
            duration,
            remaining: None,
        });
        self.refresh_mounted();
        Ok(())
    }

    pub fn dismiss(&mut self, key: &str, reason: DismissReason) -> Option<Dismissed> {
        let index = self
            .entries
            .iter()
            .position(|entry| entry.toast.key == key)?;
        let entry = self.entries.remove(index).expect("matched queue member");
        self.refresh_mounted();
        Some(Dismissed {
            toast: entry.toast,
            reason,
        })
    }

    /// Clear all entries without producing individual dismissal events.
    pub fn clear(&mut self) {
        self.entries.clear();
        self.expanded = false;
    }

    /// Advance the previous context, deliver timeouts in display order and then
    /// apply the current focus, hover and expansion context.
    ///
    /// A non-monotonic clock reading is treated as the last accepted reading.
    pub fn advance(
        &mut self,
        now: Duration,
        expanded: bool,
        hovered: bool,
        focused: bool,
    ) -> Vec<Dismissed> {
        let mut expired = Vec::new();
        if self.has_clock && !self.paused {
            let elapsed = now.saturating_sub(self.now);
            self.entries.retain_mut(|entry| {
                let Some(remaining) = &mut entry.remaining else {
                    return true;
                };
                *remaining = remaining.saturating_sub(elapsed);
                if !remaining.is_zero() {
                    return true;
                }
                expired.push(Dismissed {
                    toast: std::mem::take(&mut entry.toast),
                    reason: DismissReason::Timeout,
                });
                false
            });
        }
        self.now = now.max(self.now);
        self.has_clock = true;
        self.paused = hovered || focused;
        self.expanded = expanded;
        self.refresh_mounted();
        expired
    }

    /// Absolute elapsed time for the next mounted timer, if the clock is running.
    pub fn next_deadline(&self) -> Option<Duration> {
        if self.paused || !self.has_clock {
            return None;
        }
        self.entries
            .iter()
            .filter_map(|entry| entry.remaining)
            .min()
            .map(|remaining| self.now.saturating_add(remaining))
    }

    fn refresh_mounted(&mut self) {
        if self.entries.is_empty() {
            self.expanded = false;
        }
        for (index, entry) in self.entries.iter_mut().enumerate() {
            if index == 0 || self.expanded {
                entry.remaining = entry.remaining.or(entry.duration);
            } else {
                entry.remaining = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn timed(key: &str, seconds: u64) -> Toast {
        Toast {
            key: key.into(),
            timeout: Duration::from_secs(seconds),
            ..Toast::default()
        }
    }

    fn step(
        queue: &mut ToastQueue,
        ms: u64,
        expanded: bool,
        hover: bool,
        focus: bool,
    ) -> Vec<Dismissed> {
        queue.advance(Duration::from_millis(ms), expanded, hover, focus)
    }

    #[test]
    fn clamps_timeout_and_keeps_both_pause_sources() {
        let mut queue = ToastQueue::default();
        queue.push(timed("timed", 1)).unwrap();
        assert!(step(&mut queue, 0, false, false, false).is_empty());
        assert_eq!(queue.next_deadline(), Some(MINIMUM_TIMEOUT));
        assert!(step(&mut queue, 2200, false, true, false).is_empty());
        assert!(step(&mut queue, 9000, false, true, true).is_empty());
        assert!(step(&mut queue, 12000, false, false, true).is_empty());
        assert_eq!(queue.next_deadline(), None);
        assert!(step(&mut queue, 18000, false, false, false).is_empty());
        assert_eq!(queue.next_deadline(), Some(Duration::from_millis(20800)));
        assert!(step(&mut queue, 20799, false, false, false).is_empty());
        assert_eq!(
            step(&mut queue, 20800, false, false, false),
            [Dismissed {
                toast: timed("timed", 1),
                reason: DismissReason::Timeout
            }]
        );
        assert!(step(&mut queue, 20801, false, false, false).is_empty());
    }

    #[test]
    fn hidden_timers_restart_and_actions_persist() {
        let mut queue = ToastQueue::default();
        queue.push(timed("older", 6)).unwrap();
        step(&mut queue, 0, false, false, false);
        step(&mut queue, 4500, false, false, false);
        queue
            .push(Toast {
                action_label: "Undo".into(),
                ..timed("newer", 1)
            })
            .unwrap();
        assert_eq!(queue.next_deadline(), None);
        assert!(step(&mut queue, 14000, false, false, false).is_empty());
        assert_eq!(
            queue.entries().map(|t| t.key.as_str()).collect::<Vec<_>>(),
            ["newer", "older"]
        );
        step(&mut queue, 14000, true, false, true);
        assert_eq!(queue.next_deadline(), None);
        step(&mut queue, 15000, true, false, false);
        assert_eq!(queue.next_deadline(), Some(Duration::from_secs(21)));
        let expired = step(&mut queue, 21000, true, false, false);
        assert_eq!(expired[0].toast.key, "older");
        assert_eq!(queue.entries().next().unwrap().key, "newer");
    }

    #[test]
    fn duplicate_keys_unknown_dismiss_and_clear_are_idempotent() {
        let mut queue = ToastQueue::default();
        assert_eq!(queue.push(Toast::default()), Err(PushError::EmptyKey));
        for n in 0..64 {
            queue.push(timed(&n.to_string(), 1)).unwrap();
        }
        assert_eq!(queue.push(timed("6", 3)), Err(PushError::DuplicateKey));
        assert_eq!(queue.entries().len(), 64);
        assert_eq!(queue.entries().next().unwrap().key, "63");
        assert_eq!(
            queue.dismiss("6", DismissReason::Action).unwrap().reason,
            DismissReason::Action
        );
        assert!(queue.dismiss("6", DismissReason::CloseButton).is_none());
        queue.clear();
        assert_eq!(queue.entries().len(), 0);
        assert!(step(&mut queue, 5500, false, false, false).is_empty());
    }

    #[test]
    fn simultaneous_expiry_in_expanded_mode_dequeues_every_due_key() {
        let mut queue = ToastQueue::default();
        queue.push(timed("a", 1)).unwrap();
        queue.push(timed("b", 1)).unwrap();
        step(&mut queue, 0, true, false, false);
        let expired = step(&mut queue, 5000, true, false, false);
        assert_eq!(
            expired
                .into_iter()
                .map(|event| event.toast.key)
                .collect::<Vec<_>>(),
            ["b", "a"]
        );
        assert_eq!(queue.entries().len(), 0);
    }
}
