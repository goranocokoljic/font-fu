//! The duplicate sets, built once and kept until something they were built
//! from changes (E65.10, ADR 0027).
//!
//! A caller reads under the lock of the index ([`Index::set_reads`]), lets
//! the index go, and asks [`KeptSets::library`] for the sets: the kept ones
//! when they were built from what was just read, else a new build. So the
//! index answers other requests while the sets are built.
//!
//! - **One list.** The sets of the whole library are kept, and a scope is cut
//!   from them ([`super::of_scope`]): the queue of a folder, the plan of one
//!   of its sets and the overview share one build.
//! - **What drops it.** Nothing has to say so. The files are the same
//!   allocation as long as the index keeps them, which is until the database
//!   changes; the answers are compared; and the recommendations carry the
//!   policy, the languages and the facts they were made with.
//! - **One build at a time.** Requests that ask while a build runs wait for
//!   it and take what it made.
//!
//! The lock of the kept sets is never held while the index is read, and the
//! index is never locked while it is held.

use std::collections::{HashMap, HashSet};
use std::mem::size_of;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use fm_api::FaceId;
use fm_api::library::{CopyFacts, DuplicateScope, DuplicateSet, KeeperPolicy, KeeperReason};

use super::{SetFace, SetFile, sets_with, system_folders};
use crate::error::FmResult;
use crate::fingerprint::Fingerprint;
use crate::index::{FactsState, Index};
use crate::keeper_policy::{Characters, LanguageNames, apply_to_sets, needs_facts};

/// What the sets are built from, as the index holds it now.
#[derive(Debug, Clone)]
pub(crate) struct SetReads {
    /// The files the library shows.
    pub files: Arc<Vec<SetFile>>,
    /// The keys of the sets the user answered (E56.8).
    pub decided: HashSet<String>,
}

impl Index {
    /// Reads what the duplicate sets are built from.
    pub(crate) fn set_reads(&self) -> FmResult<SetReads> {
        Ok(SetReads {
            files: self.duplicate_set_files(&system_folders())?,
            decided: self.decided_keys()?,
        })
    }
}

/// The library's sets and the files they were built from.
#[derive(Debug, Clone)]
pub(crate) struct LibrarySets {
    pub files: Arc<Vec<SetFile>>,
    /// Every set of the library that is not answered. A set may carry the
    /// recommendation of an older policy: only the list of
    /// [`KeptSets::recommended`] is weighed by the one asked for.
    pub sets: Arc<Vec<DuplicateSet>>,
}

/// What a recommendation is made with, beside the files.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Weighing {
    policy: KeeperPolicy,
    my_languages: Vec<String>,
    /// The facts, when the policy or a language weighs one.
    facts: Option<FactsState>,
}

impl Weighing {
    pub(crate) fn new(policy: &KeeperPolicy, my_languages: &[String], facts: FactsState) -> Self {
        Self {
            policy: policy.clone(),
            my_languages: my_languages.to_vec(),
            facts: needs_facts(policy, my_languages).then_some(facts),
        }
    }

    /// Whether the facts of the copies must be read to weigh them.
    pub(crate) fn needs_facts(&self) -> bool {
        self.facts.is_some()
    }
}

#[derive(Debug)]
struct Kept {
    reads: SetReads,
    sets: Arc<Vec<DuplicateSet>>,
    /// What the recommendations in `sets` were made with; `None` without.
    weighed: Option<Weighing>,
}

impl Kept {
    fn is_of(&self, files: &Arc<Vec<SetFile>>) -> bool {
        Arc::ptr_eq(&self.reads.files, files)
    }
}

/// Called at the start of a build, so a test can hold it back.
#[cfg(test)]
pub(crate) type BuildHook = Box<dyn Fn() + Send>;

/// The kept sets of one library. Empty until the first request.
#[derive(Default)]
pub(crate) struct KeptSets {
    kept: Mutex<Option<Kept>>,
    #[cfg(test)]
    pub(crate) on_build: Mutex<Option<BuildHook>>,
    /// Builds of the sets, and of their recommendations.
    #[cfg(test)]
    pub(crate) built: [std::sync::atomic::AtomicUsize; 2],
}

impl KeptSets {
    fn lock(&self) -> MutexGuard<'_, Option<Kept>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The library's sets for `reads`: the kept ones, or a new build, which
    /// is then kept in their place.
    pub(crate) fn library(&self, reads: SetReads) -> LibrarySets {
        let mut kept = self.lock();
        if let Some(k) = &*kept
            && k.is_of(&reads.files)
            && k.reads.decided == reads.decided
        {
            return LibrarySets {
                files: reads.files,
                sets: Arc::clone(&k.sets),
            };
        }
        // The old sets go before the new ones are made.
        *kept = None;
        #[cfg(test)]
        self.building(0);
        let sets = Arc::new(sets_with(
            &reads.files,
            &DuplicateScope::Library,
            &reads.decided,
        ));
        let files = Arc::clone(&reads.files);
        *kept = Some(Kept {
            reads,
            sets: Arc::clone(&sets),
            weighed: None,
        });
        LibrarySets { files, sets }
    }

    /// The sets of `library` with the recommendations of `weighing`, when
    /// those are kept.
    pub(crate) fn recommended(
        &self,
        library: &LibrarySets,
        weighing: &Weighing,
    ) -> Option<Arc<Vec<DuplicateSet>>> {
        self.lock()
            .as_ref()
            .filter(|k| k.is_of(&library.files) && k.weighed.as_ref() == Some(weighing))
            .map(|k| Arc::clone(&k.sets))
    }

    /// The sets of `library`, each with its recommendation by `weighing`,
    /// kept in the place of the sets without. `facts` are those of the
    /// copies, when the weighing needs them; they are not kept, as a page
    /// reads its own. `characters` are those the character guard weighs
    /// (E65.4); they change only with a file, which drops the sets.
    pub(crate) fn recommend(
        &self,
        library: &LibrarySets,
        weighing: Weighing,
        facts: &HashMap<FaceId, CopyFacts>,
        characters: &Characters,
        names: &LanguageNames,
    ) -> Arc<Vec<DuplicateSet>> {
        let mut kept = self.lock();
        let current = kept.as_mut().filter(|k| k.is_of(&library.files));
        if let Some(k) = &current
            && k.weighed.as_ref() == Some(&weighing)
        {
            return Arc::clone(&k.sets);
        }
        #[cfg(test)]
        self.building(1);
        let mut sets = library.sets.as_ref().clone();
        for copy in sets.iter_mut().flat_map(|s| s.copies.iter_mut()) {
            copy.facts = copy.face.and_then(|f| facts.get(&f).cloned());
        }
        apply_to_sets(
            &mut sets,
            &library.files,
            characters,
            &weighing.policy,
            &weighing.my_languages,
            names,
        );
        for copy in sets.iter_mut().flat_map(|s| s.copies.iter_mut()) {
            copy.facts = None;
        }
        let sets = Arc::new(sets);
        // Only over the same list: a request that began before a change must
        // not put its older sets in the place of the newer.
        if let Some(k) = current
            && Arc::ptr_eq(&k.sets, &library.sets)
        {
            k.sets = Arc::clone(&sets);
            k.weighed = Some(weighing);
        }
        sets
    }

    /// The bytes held now: the files, the sets and their recommendations,
    /// by the length of what each holds (not the allocator's rounding).
    pub(crate) fn bytes(&self) -> usize {
        self.lock().as_ref().map_or(0, |k| {
            k.reads.files.iter().map(file_bytes).sum::<usize>()
                + k.sets.iter().map(set_bytes).sum::<usize>()
                + k.reads
                    .decided
                    .iter()
                    .map(|key| size_of::<String>() + key.len())
                    .sum::<usize>()
        })
    }

    /// Forgets what is kept, as if no request had come yet.
    #[cfg(test)]
    pub(crate) fn forget(&self) {
        *self.lock() = None;
    }

    #[cfg(test)]
    fn building(&self, what: usize) {
        self.built[what].fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if let Some(hook) = &*self.on_build.lock().unwrap_or_else(PoisonError::into_inner) {
            hook();
        }
    }
}

/// The heap part of a text; its place is counted with its owner.
fn heap(s: &str) -> usize {
    s.len()
}

/// Texts in a list, each with its place there.
fn texts(list: &[String]) -> usize {
    list.iter().map(|s| size_of::<String>() + s.len()).sum()
}

fn file_bytes(f: &SetFile) -> usize {
    size_of::<SetFile>()
        + heap(&f.path)
        + heap(&f.hash)
        + f.faces
            .iter()
            .map(|x| {
                size_of::<SetFace>()
                    + heap(&x.name)
                    + x.version.as_deref().map_or(0, str::len)
                    + x.drawing.as_deref().map_or(0, drawing_bytes)
            })
            .sum::<usize>()
}

fn drawing_bytes(d: &Fingerprint) -> usize {
    size_of::<Fingerprint>() + size_of_val(d.vector.as_slice())
}

fn reason_bytes(r: &KeeperReason) -> usize {
    texts(&r.kept) + texts(&r.other) + heap(&r.other_path) + heap(&r.sentence)
}

fn set_bytes(s: &DuplicateSet) -> usize {
    let copies: usize = s
        .copies
        .iter()
        .map(|c| {
            std::mem::size_of_val(c)
                + heap(&c.path)
                + heap(&c.hash)
                + c.version.as_deref().map_or(0, str::len)
                + texts(&c.identical_with)
                + texts(&c.other_sets)
        })
        .sum();
    let recommendation = s.recommendation.as_ref().map_or(0, |r| {
        r.keeper.as_deref().map_or(0, str::len)
            + r.reason.as_ref().map_or(0, reason_bytes)
            + r.keep
                .iter()
                .map(|k| {
                    std::mem::size_of_val(k)
                        + heap(&k.path)
                        + texts(&k.languages_only_here)
                        + texts(&k.fonts_only_here)
                        + texts(&k.characters_only_here.first)
                        + size_of_val(k.characters_only_here.code_points.as_slice())
                        + heap(&k.sentence)
                })
                .sum::<usize>()
            + r.remove
                .iter()
                .map(|x| std::mem::size_of_val(x) + heap(&x.path) + reason_bytes(&x.reason))
                .sum::<usize>()
    });
    size_of::<DuplicateSet>()
        + heap(&s.id)
        + s.postscript_name.as_deref().map_or(0, str::len)
        + copies
        + s.groups
            .iter()
            .map(|g| size_of::<Vec<String>>() + texts(g))
            .sum::<usize>()
        + recommendation
}
