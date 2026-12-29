//! What the duplicate reads found, kept until the database changes.
//!
//! The duplicate groups ([`Index::duplicates`]), the files of the duplicate
//! sets ([`Index::duplicate_set_files`]) and the groups under a keeper policy
//! ([`Index::policy_groups`]) each read every file of the library: seconds
//! on a library of 50 000 fonts. The app asks for them again and again while
//! nothing changed (the problems list, the duplicate summary, the queue), so
//! they are read once per database state, stamped as the search cache is
//! ([`Index::search_stamp`]).
//!
//! The files are shared, not copied, so a caller builds from them after it
//! let the index go ([`crate::duplicate_sets::kept`], E65.10). As long as the
//! answer is the kept one, it is the same allocation: that is how the sets
//! built from it are known to be current.

use std::path::PathBuf;
use std::sync::Arc;

use fm_api::library::DuplicateGroup;

use super::search::SearchStamp;
use super::{FmResult, Index};
use crate::duplicate_sets::SetFile;

/// A mark of what the index said about the faces (ratings, tags,
/// activations and so on) at one moment: equal to a later one only when
/// nothing of it changed between.
#[derive(Debug, Clone, Default)]
pub(crate) struct FactsState(Arc<()>);

impl PartialEq for FactsState {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

/// The kept answers and the database state they were read at.
#[derive(Default)]
pub(super) struct Derived {
    stamp: Option<SearchStamp>,
    duplicates: Option<Vec<DuplicateGroup>>,
    /// The files, and the system folders they were read with.
    set_files: Option<(Vec<PathBuf>, Arc<Vec<SetFile>>)>,
    /// Which facts of the copies the index holds now.
    facts: FactsState,
    /// The groups under a keeper policy, and the caller's key of that policy.
    policy_groups: Option<(String, Vec<DuplicateGroup>)>,
}

impl Derived {
    /// Whether both duplicate reads are held.
    #[cfg(test)]
    pub(super) fn is_kept(&self) -> bool {
        self.duplicates.is_some() && self.set_files.is_some()
    }
}

impl Index {
    /// Forgets the kept answers when the database changed since.
    fn fresh_derived(&self) -> FmResult<()> {
        let stamp = Some(self.search_stamp()?);
        let mut derived = self.derived.borrow_mut();
        if derived.stamp != stamp {
            *derived = Derived {
                stamp,
                ..Derived::default()
            };
        }
        Ok(())
    }

    /// Keeps the answers over a write of this connection that changed none
    /// of them (the trait pass's batches), as [`Index::keep_search_rows`]
    /// keeps the searchable rows: only when they were current at `before`
    /// and no other process committed since.
    pub(super) fn keep_derived(&self, before: SearchStamp, after: SearchStamp) {
        let mut derived = self.derived.borrow_mut();
        if derived.stamp == Some(before) && after.0 == before.0 {
            derived.stamp = Some(after);
        }
    }

    /// Keeps the duplicate groups and the set files over a write of this
    /// connection that changed no file and no face, only what the user says
    /// about faces (a rating, a favorite mark). The keepers of a policy are
    /// forgotten: a policy may prefer the copy the user rated or marked.
    pub(super) fn keep_file_reads(&self, before: SearchStamp, after: SearchStamp) {
        let mut derived = self.derived.borrow_mut();
        if derived.stamp == Some(before) && after.0 == before.0 {
            derived.stamp = Some(after);
            derived.policy_groups = None;
            derived.facts = FactsState::default();
        }
    }

    /// Forgets the kept answers, whatever their stamp says.
    pub(crate) fn forget_derived(&self) {
        *self.derived.borrow_mut() = Derived::default();
    }

    /// Which facts of the copies ([`Index::copy_facts`]) the index holds now.
    pub(crate) fn facts_state(&self) -> FmResult<FactsState> {
        self.fresh_derived()?;
        Ok(self.derived.borrow().facts.clone())
    }

    /// The kept duplicate groups, or those `read` finds.
    pub(super) fn kept_duplicates(
        &self,
        read: impl FnOnce() -> FmResult<Vec<DuplicateGroup>>,
    ) -> FmResult<Vec<DuplicateGroup>> {
        self.fresh_derived()?;
        if let Some(groups) = &self.derived.borrow().duplicates {
            return Ok(groups.clone());
        }
        let groups = read()?;
        self.derived.borrow_mut().duplicates = Some(groups.clone());
        Ok(groups)
    }

    /// The kept files of the duplicate sets for `system`, or those `read`
    /// finds.
    pub(super) fn kept_set_files(
        &self,
        system: &[PathBuf],
        read: impl FnOnce() -> FmResult<Vec<SetFile>>,
    ) -> FmResult<Arc<Vec<SetFile>>> {
        self.fresh_derived()?;
        if let Some((folders, files)) = &self.derived.borrow().set_files
            && folders == system
        {
            return Ok(Arc::clone(files));
        }
        let files = Arc::new(read()?);
        self.derived.borrow_mut().set_files = Some((system.to_vec(), Arc::clone(&files)));
        Ok(files)
    }

    /// The duplicate groups under a keeper policy: those kept for `key`
    /// while the database did not change, or those `make` builds. `key`
    /// names everything outside the database that `make` reads (the policy
    /// and the languages of the settings).
    pub(crate) fn policy_groups<E: From<crate::error::FmError>>(
        &self,
        key: &str,
        make: impl FnOnce() -> Result<Vec<DuplicateGroup>, E>,
    ) -> Result<Vec<DuplicateGroup>, E> {
        self.fresh_derived()?;
        if let Some((kept, groups)) = &self.derived.borrow().policy_groups
            && kept == key
        {
            return Ok(groups.clone());
        }
        // `make` reads the index, this cache included: no borrow is held.
        let groups = make()?;
        self.fresh_derived()?;
        self.derived.borrow_mut().policy_groups = Some((key.to_owned(), groups.clone()));
        Ok(groups)
    }
}
