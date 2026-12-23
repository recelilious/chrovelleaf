// SPDX-License-Identifier: Apache-2.0
// Included inside properties::single_linked_list_pin. The public and FFI
// layouts stay unchanged. Only recycle storage from dependency re-evaluation.
type Edge = SingleLinkedListPinNode<super::DependencyNode>;

#[cfg(feature = "std")]
std::thread_local! {
    // No live values, owners or property links survive in the spare storage.
    static SPARES: core::cell::RefCell<alloc::vec::Vec<alloc::boxed::Box<core::mem::MaybeUninit<Edge>>>> =
        const { core::cell::RefCell::new(alloc::vec::Vec::new()) };
}

// A wide tracking root can detach tens of thousands of edges in one call.
// Bound transient capacity and release excess blocks if the next graph shrank.
pub(super) struct Reclaim(usize);

impl Drop for Reclaim {
    fn drop(&mut self) {
        #[cfg(feature = "std")]
        if self.0 != usize::MAX {
            let _ = SPARES.try_with(|slots| {
                if let Ok(mut slots) = slots.try_borrow_mut() {
                    slots.truncate(self.0);
                }
            });
        }
    }
}

impl SingleLinkedListPinHead<super::DependencyNode> {
    pub(super) fn clear_dependencies(&mut self) -> Reclaim {
        let mut reclaim = Reclaim(usize::MAX);
        #[cfg(feature = "std")]
        if self.0.is_some() {
            let _ = SPARES.try_with(|slots| {
                let Ok(mut slots) = slots.try_borrow_mut() else {
                    return;
                };
                let keep = slots.len().max(256);
                while slots.len() < 32768 {
                    let Some(ptr) = self.0 else { break };
                    // SAFETY: this head owns the allocation. Unlink and run
                    // DependencyNode::drop in place before reusing any bytes.
                    // Edge and MaybeUninit<Edge> have the same allocation
                    // layout, allocated by the global allocator. The next
                    // pointer is Copy and needs no destructor.
                    let block = unsafe {
                        let raw = ptr.as_ptr();
                        self.0 = (*raw).next;
                        core::ptr::drop_in_place(&raw mut (*raw).value);
                        alloc::boxed::Box::from_raw(raw.cast::<core::mem::MaybeUninit<Edge>>())
                    };
                    slots.push(block);
                }
                if slots.len() > keep {
                    reclaim.0 = keep;
                }
            });
        }
        // Original iterative destruction for overflow, shutdown and no_std.
        if self.0.is_some() {
            *self = Self::default();
        }
        reclaim
    }

    pub(super) fn push_dependency(
        &mut self,
        value: super::DependencyNode,
    ) -> Pin<&super::DependencyNode> {
        #[cfg(feature = "std")]
        if let Ok(Some(block)) = SPARES.try_with(|slots| slots.try_borrow_mut().ok()?.pop()) {
            let raw = alloc::boxed::Box::into_raw(block).cast::<Edge>();
            // SAFETY: exclusively owned, aligned storage. Install a fresh
            // value at its final address before exposing any pinned reference.
            unsafe {
                raw.write(Edge {
                    next: self.0,
                    value,
                });
                self.0 = NonNull::new(raw);
                return Pin::new_unchecked(&(*raw).value);
            }
        }
        self.push_front(value)
    }
}
