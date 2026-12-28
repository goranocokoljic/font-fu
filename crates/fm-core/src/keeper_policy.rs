//! The keeper policy (E56.4, ADR 0027): which copy of a duplicate set to
//! keep, by an ordered list of rules, with the language guard.
//!
//! - The rules rank the copies outside the system font folders. A copy that
//!   wins a rule wins the set; a tie goes to the next rule; the last rule is
//!   always the path A to Z, so the answer never depends on chance.
//! - The newest version decides only between two readable versions (E65.2): a
//!   copy with none, or with a string that is not a version, is never older
//!   or newer than another, and the tie goes to the next rule.
//! - The **language guard** is not a rule, and the order cannot turn it off:
//!   after the rules chose the keeper, the copies that cover one of my
//!   languages in full that the kept copies do not are kept too, until every
//!   language some copy covers is kept. A set in which no copy covers all of
//!   them is answered "keep both", each kept copy with the languages it alone
//!   has.
//! - The **character guard** (E65.4) stands beside it and is no rule either:
//!   a copy with characters no kept copy has is kept, apart from the few a
//!   converter adds ([`characters::ALLOWANCE`]). The language guard goes
//!   first, and a copy it keeps is not named twice.
//! - One name is no proof of one font: the rules and the guards run inside
//!   each group of copies that draw alike ([`DuplicateSet::groups`]), and no
//!   copy is removed for a copy of another group (E65.4).
//! - A copy in a system font folder is outside the policy and always kept
//!   (rule 4). A copy whose file alone holds another font (a collection
//!   file) is kept, so the last copy of a font is never recommended for
//!   removal.
//!
//! Every recommendation carries the rule that decided and the values it
//! compared, with one sentence the UI, the CLI and MCP all show.

use std::cmp::Ordering;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use fm_api::FaceId;
use fm_api::common::FontFormat;
use fm_api::library::{
    CopyFacts, DuplicateGroup, DuplicateKind, DuplicateLevel, DuplicateSet, GlyphChange,
    KeeperOutcome, KeeperPolicy, KeeperPolicyPreview, KeeperReason, KeeperRecommendation,
    KeeperRule, KeptBecause, KeptCopy, RemovedCopy, VersionKey, format_from_extension, rank_copies,
    readable_version,
};
use fm_api::settings::MyLanguagesStatus;
use fm_platform::paths::{Os, is_within};

use crate::charsets;
use crate::coverage::CodePointSet;
use crate::duplicate_sets::{SetFile, name_groups};
use crate::error::FmResult;
use crate::my_languages;

pub mod characters;

use characters::{ALLOWANCE, only_in};

/// One copy as the policy weighs it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Candidate {
    /// Absolute file path.
    pub path: String,
    /// Version string (name ID 5) of the face the set is about.
    pub version: Option<String>,
    /// The format the file's extension names, as
    /// [`DuplicateGroup::choose_keeper`] reads it, so the default policy
    /// with no language set gives its keeper; `None` for another extension.
    pub format: Option<FontFormat>,
    /// The source is the library folder.
    pub in_library_folder: bool,
    /// The file is in a system font folder: outside the policy, always kept.
    pub system: bool,
    /// What the index knows of the face; `None` reads as no languages, no
    /// glyph count, static, no metadata, not active.
    pub facts: Option<CopyFacts>,
    /// The fonts (PostScript names) this file holds, each with every file
    /// of the library that holds it, this one included.
    pub holds: Vec<HeldFont>,
    /// The characters of the face, from the coverage in the index
    /// ([`Characters`]); `None` when the index does not hold it.
    pub characters: Option<Arc<CodePointSet>>,
}

/// The characters of the faces, by id
/// ([`crate::index::Index::face_characters`]).
pub type Characters = HashMap<FaceId, Arc<CodePointSet>>;

/// One font a file holds, with the files that hold it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct HeldFont {
    /// PostScript name.
    pub name: String,
    /// Every file that holds it, by path.
    pub holders: Vec<String>,
}

/// The names of the language presets, for the sentences.
#[derive(Debug, Clone, Default)]
pub struct LanguageNames(HashMap<String, String>);

impl LanguageNames {
    /// The names of every preset; nothing is read when `my_languages` is
    /// empty, as no sentence then names a language.
    pub fn load(my_languages: &[String]) -> FmResult<Self> {
        if my_languages.is_empty() {
            return Ok(Self::default());
        }
        Ok(Self(
            charsets::load()?
                .into_iter()
                .map(|c| (c.code, c.name))
                .collect(),
        ))
    }

    fn name<'a>(&'a self, id: &'a str) -> &'a str {
        self.0.get(id).map_or(id, String::as_str)
    }

    /// `ids` by name: "A", "A and B", "A, B and C".
    pub(crate) fn list(&self, ids: &[String]) -> String {
        words(ids.iter().map(|id| self.name(id).to_owned()).collect())
    }
}

/// `items` joined as a sentence lists them.
fn words(items: Vec<String>) -> String {
    match items.as_slice() {
        [] => String::new(),
        [one] => one.clone(),
        [init @ .., last] => format!("{} and {last}", init.join(", ")),
    }
}

/// Whether the policy reads the facts of the copies (the index's
/// `copy_facts`): a language is set, or a rule weighs a fact.
pub fn needs_facts(policy: &KeeperPolicy, my_languages: &[String]) -> bool {
    !my_languages.is_empty()
        || policy.rules.iter().any(|r| {
            matches!(
                r,
                KeeperRule::Variable
                    | KeeperRule::MostGlyphs
                    | KeeperRule::UserMetadata
                    | KeeperRule::ActiveOrRequested
            )
        })
}

/// What one call weighs with: the normalized policy and my languages.
struct Ctx<'a> {
    policy: KeeperPolicy,
    languages: Vec<String>,
    names: &'a LanguageNames,
}

impl Ctx<'_> {
    /// My languages `c` covers in full, in my order.
    fn full(&self, c: &Candidate) -> Vec<String> {
        self.mine(c.facts.as_ref().map(|f| f.languages_full.as_slice()))
    }

    /// My languages `c` has `locl` forms for, in my order.
    fn locl(&self, c: &Candidate) -> Vec<String> {
        self.mine(c.facts.as_ref().map(|f| f.languages_locl.as_slice()))
    }

    fn mine(&self, ids: Option<&[String]>) -> Vec<String> {
        let ids = ids.unwrap_or_default();
        self.languages
            .iter()
            .filter(|l| ids.contains(l))
            .cloned()
            .collect()
    }

    /// Where `c` stands in the preferred folders: 0 is best; outside them
    /// all, their count.
    fn folder_rank(&self, c: &Candidate) -> usize {
        let folders = &self.policy.preferred_folders;
        folders
            .iter()
            .position(|f| is_within(Os::current(), Path::new(&c.path), Path::new(f)))
            .unwrap_or(folders.len())
    }

    /// `a` against `b` by one rule: `Less` when `a` wins it.
    fn compare(&self, rule: KeeperRule, a: &Candidate, b: &Candidate) -> Ordering {
        match rule {
            KeeperRule::MyLanguages => self.full(b).len().cmp(&self.full(a).len()),
            KeeperRule::MyLanguagesLocl => self.locl(b).len().cmp(&self.locl(a).len()),
            KeeperRule::NewestVersion => {
                let key = |c: &Candidate| VersionKey::of(c.version.as_deref());
                VersionKey::newer_first(key(a).as_ref(), key(b).as_ref())
            }
            KeeperRule::Format => self
                .policy
                .format_rank(a.format)
                .cmp(&self.policy.format_rank(b.format)),
            KeeperRule::Variable => variable(b).cmp(&variable(a)),
            KeeperRule::MostGlyphs => {
                let key = |c: &Candidate| {
                    let n = glyphs(c);
                    (n.is_none(), std::cmp::Reverse(n))
                };
                key(a).cmp(&key(b))
            }
            KeeperRule::PreferredFolder => self.folder_rank(a).cmp(&self.folder_rank(b)),
            KeeperRule::LibraryFolder => b.in_library_folder.cmp(&a.in_library_folder),
            KeeperRule::UserMetadata => metadata(b).len().cmp(&metadata(a).len()),
            KeeperRule::ActiveOrRequested => active(b).is_some().cmp(&active(a).is_some()),
            KeeperRule::Path => a.path.cmp(&b.path),
        }
    }

    /// `a` against `b` by every rule in order. No order by itself when only
    /// some copies have a readable version: see [`rank_copies`].
    fn rank(&self, a: &Candidate, b: &Candidate) -> Ordering {
        self.policy
            .rules
            .iter()
            .map(|&r| self.compare(r, a, b))
            .find(|o| o.is_ne())
            .unwrap_or(Ordering::Equal)
    }

    /// Why `kept` stands before `other`: the first rule that tells them
    /// apart, its values and its sentence.
    fn reason(&self, kept: &Candidate, other: &Candidate) -> KeeperReason {
        let rule = self
            .policy
            .rules
            .iter()
            .copied()
            .find(|&r| self.compare(r, kept, other).is_lt())
            .unwrap_or(KeeperRule::Path);
        let (k, o, sentence) = match rule {
            KeeperRule::MyLanguages | KeeperRule::MyLanguagesLocl => {
                let of = |c| {
                    if rule == KeeperRule::MyLanguages {
                        self.full(c)
                    } else {
                        self.locl(c)
                    }
                };
                let (k, o) = (of(kept), of(other));
                let only: Vec<String> = k.iter().filter(|l| !o.contains(l)).cloned().collect();
                let what = if rule == KeeperRule::MyLanguages {
                    "covers"
                } else {
                    "has local forms (locl) for"
                };
                let sentence = format!(
                    "Kept: {what} {}, the other copy does not.",
                    self.names.list(&only)
                );
                (k, o, sentence)
            }
            KeeperRule::NewestVersion => {
                // The rule decides only between two readable versions.
                let (k, o) = (version(kept), version(other));
                let sentence = format!("Kept: version {k}, the other copy has version {o}.");
                (vec![k], vec![o], sentence)
            }
            KeeperRule::Format => {
                let (k, o) = (format_name(kept.format), format_name(other.format));
                let sentence = format!("Kept: {k} comes before {o} in your order of formats.");
                (vec![k.to_owned()], vec![o.to_owned()], sentence)
            }
            KeeperRule::Variable => (
                vec!["variable".to_owned()],
                vec!["static".to_owned()],
                "Kept: a variable font, the other copy is static.".to_owned(),
            ),
            KeeperRule::MostGlyphs => {
                let k = glyphs(kept).unwrap_or_default();
                let sentence = match glyphs(other) {
                    Some(o) => format!("Kept: {k} glyphs, the other copy has {o}."),
                    None => format!("Kept: {k} glyphs, the other copy's are not counted yet."),
                };
                (
                    vec![k.to_string()],
                    glyphs(other).map(|n| n.to_string()).into_iter().collect(),
                    sentence,
                )
            }
            KeeperRule::PreferredFolder => {
                let folder = |c| {
                    self.policy
                        .preferred_folders
                        .get(self.folder_rank(c))
                        .cloned()
                };
                let k = folder(kept).unwrap_or_default();
                let sentence =
                    format!("Kept: in {k}, which comes first in your preferred folders.");
                (vec![k], folder(other).into_iter().collect(), sentence)
            }
            KeeperRule::LibraryFolder => (
                vec!["libraryFolder".to_owned()],
                Vec::new(),
                "Kept: in the library folder, the other copy is not.".to_owned(),
            ),
            KeeperRule::UserMetadata => {
                let (k, o) = (metadata(kept), metadata(other));
                let theirs = if o.is_empty() {
                    "none of it".to_owned()
                } else {
                    format!(
                        "only {}",
                        words(o.iter().map(|s| (*s).to_owned()).collect())
                    )
                };
                let sentence = format!(
                    "Kept: carries your {}, the other copy {theirs}.",
                    words(k.iter().map(|s| (*s).to_owned()).collect())
                );
                let own = |v: Vec<&str>| v.into_iter().map(str::to_owned).collect();
                (own(k), own(o), sentence)
            }
            KeeperRule::ActiveOrRequested => (
                active(kept).into_iter().map(str::to_owned).collect(),
                Vec::new(),
                "Kept: active or asked for by a document, the other copy is not.".to_owned(),
            ),
            KeeperRule::Path => (
                vec![kept.path.clone()],
                vec![other.path.clone()],
                "Kept: its path comes first from A to Z; nothing else tells the copies apart."
                    .to_owned(),
            ),
        };
        KeeperReason {
            rule,
            kept: k,
            other: o,
            other_path: other.path.clone(),
            sentence,
        }
    }

    /// Why `lost` is not the keeper `winner`. A copy that an even newer copy
    /// beat may still win against a keeper without a readable version by the
    /// later rules: its reason is then its version against the newest one
    /// among `ranked`.
    fn removal_reason(
        &self,
        winner: &Candidate,
        lost: &Candidate,
        ranked: &[&Candidate],
    ) -> KeeperReason {
        if self.rank(winner, lost).is_lt() {
            return self.reason(winner, lost);
        }
        let newer = ranked
            .iter()
            .find(|c| self.compare(KeeperRule::NewestVersion, c, lost).is_lt());
        let Some(newer) = newer else {
            return self.reason(winner, lost);
        };
        let (k, o) = (version(newer), version(lost));
        KeeperReason {
            rule: KeeperRule::NewestVersion,
            sentence: format!(
                "Not kept: version {o}, the copy at {} has version {k}.",
                newer.path
            ),
            kept: vec![k],
            other: vec![o],
            other_path: lost.path.clone(),
        }
    }
}

/// The readable version of `c`, trimmed; empty when it has none.
fn version(c: &Candidate) -> String {
    readable_version(c.version.as_deref())
        .unwrap_or_default()
        .to_owned()
}

fn variable(c: &Candidate) -> bool {
    c.facts.as_ref().is_some_and(|f| f.variable)
}

fn glyphs(c: &Candidate) -> Option<u32> {
    c.facts.as_ref().and_then(|f| f.glyph_count)
}

/// The kinds of the user's metadata `c` carries.
fn metadata(c: &Candidate) -> Vec<&'static str> {
    let Some(f) = &c.facts else {
        return Vec::new();
    };
    [
        (f.favorite, "favorite"),
        (f.rating.is_some(), "rating"),
        (!f.tags.is_empty(), "tags"),
        (f.has_notes, "notes"),
        (!f.collections.is_empty(), "collections"),
        (!f.sets.is_empty(), "sets"),
    ]
    .into_iter()
    .filter_map(|(has, kind)| has.then_some(kind))
    .collect()
}

/// `active` when the app activated `c`, `requested` when only a document
/// asked for it, `None` otherwise.
fn active(c: &Candidate) -> Option<&'static str> {
    let f = c.facts.as_ref()?;
    if f.activation.is_some() {
        Some("active")
    } else if !f.activation_documents.is_empty() {
        Some("requested")
    } else {
        None
    }
}

/// A format as a sentence names it.
fn format_name(format: Option<FontFormat>) -> &'static str {
    match format {
        Some(FontFormat::Otf) => "OpenType CFF",
        Some(FontFormat::Ttf) => "TrueType",
        Some(FontFormat::Ttc) => "a TrueType collection",
        Some(FontFormat::Otc) => "an OpenType collection",
        Some(FontFormat::Woff) => "WOFF",
        Some(FontFormat::Woff2) => "WOFF2",
        Some(FontFormat::Type1) => "Type 1",
        Some(FontFormat::Dfont) => "a dfont",
        Some(FontFormat::Bitmap) => "a bitmap font",
        None => "a file that is no font",
    }
}

/// One copy a group keeps, with why.
struct Kept {
    /// Its place among the copies of the set.
    copy: usize,
    because: KeptBecause,
    /// What the character guard keeps it for.
    characters: GlyphChange,
}

impl Kept {
    fn new(copy: usize, because: KeptBecause) -> Self {
        Self {
            copy,
            because,
            characters: GlyphChange::default(),
        }
    }
}

/// The answer for the copies of one group: copies that draw alike.
struct Group {
    /// The copies outside the system folders, best first.
    ranked: Vec<usize>,
    /// The kept copies: the keeper, the system copies, the language guard's,
    /// the character guard's.
    kept: Vec<Kept>,
    /// A guard kept a copy, and no one copy has all the others have.
    keep_both: bool,
}

impl Group {
    fn keeps(&self, copy: usize) -> bool {
        self.kept.iter().any(|k| k.copy == copy)
    }

    /// The copies to remove, in the order of the rules.
    fn removed(&self) -> impl Iterator<Item = usize> + '_ {
        self.ranked.iter().copied().filter(|&i| !self.keeps(i))
    }

    /// The copies to remove by what each has that is missing: the one with
    /// the most, on a tie the one the rules rank first; `None` when none
    /// has more than `allowance`.
    fn richest(&self, allowance: usize, missing: impl Fn(usize) -> usize) -> Option<usize> {
        self.removed()
            .map(|i| (i, missing(i)))
            .filter(|&(_, n)| n > allowance)
            .fold(None::<(usize, usize)>, |best, (i, n)| match best {
                Some((_, m)) if m >= n => best,
                _ => Some((i, n)),
            })
            .map(|(i, _)| i)
    }

    /// Runs the rules and both guards over `members`, copies that draw alike.
    fn new(ctx: &Ctx<'_>, copies: &[Candidate], members: &[usize]) -> Self {
        let ranked: Vec<usize> = rank_copies(
            members
                .iter()
                .copied()
                .filter(|&i| !copies[i].system)
                .collect(),
            |&i| readable_version(copies[i].version.as_deref()).is_some(),
            |&a, &b| ctx.rank(&copies[a], &copies[b]),
        );
        let system = members.iter().copied().filter(|&i| copies[i].system);
        let kept = ranked
            .first()
            .map(|&winner| Kept::new(winner, KeptBecause::Policy))
            .into_iter()
            .chain(system.map(|i| Kept::new(i, KeptBecause::System)))
            .collect();
        let mut group = Self {
            ranked,
            kept,
            keep_both: false,
        };
        let languages = group.guard_languages(ctx, copies, members);
        let characters = group.guard_characters(copies, members);
        group.keep_both = languages || characters;
        group
    }

    /// The language guard: keeps copies until every one of my languages
    /// some copy covers in full is kept. Whether it answers "keep both".
    fn guard_languages(&mut self, ctx: &Ctx<'_>, copies: &[Candidate], members: &[usize]) -> bool {
        let cover: HashMap<usize, BTreeSet<String>> = members
            .iter()
            .map(|&i| (i, ctx.full(&copies[i]).into_iter().collect()))
            .collect();
        let all: BTreeSet<&String> = cover.values().flatten().collect();
        let mut covered: BTreeSet<&String> =
            self.kept.iter().flat_map(|k| &cover[&k.copy]).collect();
        let mut guarded = false;
        while let Some(i) = self.richest(0, |i| {
            cover[&i].iter().filter(|l| !covered.contains(l)).count()
        }) {
            covered.extend(&cover[&i]);
            self.kept.push(Kept::new(i, KeptBecause::Languages));
            guarded = true;
        }
        guarded && !cover.values().any(|c| all.iter().all(|l| c.contains(*l)))
    }

    /// The character guard (E65.4): keeps copies until none to remove has
    /// more characters than the allowance that no kept copy has. Whether it
    /// answers "keep both". A copy whose coverage the index does not hold
    /// has none to lose.
    fn guard_characters(&mut self, copies: &[Candidate], members: &[usize]) -> bool {
        let none = CodePointSet::default();
        let of = |i: usize| copies[i].characters.as_deref().unwrap_or(&none);
        let mut held = CodePointSet::default();
        for k in &self.kept {
            held.add(of(k.copy));
        }
        let mut guarded = false;
        while let Some(i) = self.richest(ALLOWANCE, |i| only_in(of(i), &held).len()) {
            self.kept.push(Kept {
                characters: characters::change(&only_in(of(i), &held)),
                ..Kept::new(i, KeptBecause::Drawing)
            });
            held.add(of(i));
            guarded = true;
        }
        guarded
            && !members.iter().any(|&one| {
                members
                    .iter()
                    .all(|&other| only_in(of(other), of(one)).len() <= ALLOWANCE)
            })
    }
}

/// The places in `copies` of each group of `groups` (paths), in their
/// order; one group of every copy when there are none. A copy no group
/// names is with the others no group names: it is never removed for a copy
/// it was not compared with.
pub(crate) fn members_of(copies: &[Candidate], groups: &[Vec<String>]) -> Vec<Vec<usize>> {
    let mut left: Vec<usize> = (0..copies.len()).collect();
    let mut out: Vec<Vec<usize>> = Vec::with_capacity(groups.len() + 1);
    for group in groups {
        let (members, rest) = left
            .into_iter()
            .partition(|&i| group.contains(&copies[i].path));
        out.push(members);
        left = rest;
    }
    out.push(left);
    out.retain(|members| !members.is_empty());
    out
}

/// A recommendation and, for each copy, the keeper of its group.
pub(crate) struct Weighed {
    pub(crate) recommendation: KeeperRecommendation,
    /// By path; a copy whose group has no keeper (system copies only) is
    /// left out.
    pub(crate) keepers: HashMap<String, String>,
}

/// What `policy` and the guards recommend for the copies of one set. Every
/// copy ends in exactly one of `keep` and `remove`.
///
/// `groups` are the paths of the copies that draw alike
/// ([`DuplicateSet::groups`]); none means one group. The policy and the
/// guards run inside each group, so no copy is removed for a copy that
/// draws another font (E65.4).
pub fn recommend(
    copies: &[Candidate],
    groups: &[Vec<String>],
    policy: &KeeperPolicy,
    my_languages: &[String],
    names: &LanguageNames,
) -> KeeperRecommendation {
    weigh(copies, groups, policy, my_languages, names).recommendation
}

/// [`recommend`] with the keeper of each copy's group.
pub(crate) fn weigh(
    copies: &[Candidate],
    groups: &[Vec<String>],
    policy: &KeeperPolicy,
    my_languages: &[String],
    names: &LanguageNames,
) -> Weighed {
    let applied = my_languages::apply(my_languages, <[String]>::to_vec);
    let ctx = Ctx {
        policy: policy.normalized(),
        languages: applied.outcome.unwrap_or_default(),
        names,
    };
    let members = members_of(copies, groups);
    let mut groups: Vec<Group> = members
        .iter()
        .map(|members| Group::new(&ctx, copies, members))
        .collect();
    let several = groups.len() > 1;
    // The last copy of a font: while the copies to remove, of every group,
    // hold a font no file outside them holds, keep the first of them.
    let mut lost_fonts: HashMap<usize, Vec<String>> = HashMap::new();
    loop {
        let gone: HashSet<&str> = groups
            .iter()
            .flat_map(Group::removed)
            .map(|i| copies[i].path.as_str())
            .collect();
        let found = groups.iter().enumerate().find_map(|(g, group)| {
            group.removed().find_map(|i| {
                let lost: Vec<String> = copies[i]
                    .holds
                    .iter()
                    .filter(|h| h.holders.iter().all(|p| gone.contains(p.as_str())))
                    .map(|h| h.name.clone())
                    .collect();
                (!lost.is_empty()).then_some((g, i, lost))
            })
        });
        let Some((g, i, lost)) = found else { break };
        lost_fonts.insert(i, lost);
        groups[g].kept.push(Kept::new(i, KeptBecause::LastCopy));
    }

    let mut lead: Vec<KeptCopy> = Vec::new();
    let mut others: Vec<KeptCopy> = Vec::new();
    let mut remove: Vec<RemovedCopy> = Vec::new();
    let mut keepers: HashMap<String, String> = HashMap::new();
    let mut first: Option<(String, Option<KeeperReason>)> = None;
    for (group, members) in groups.iter().zip(&members) {
        let alone = several && members.len() == 1;
        let reason = match group.ranked[..] {
            [winner, second, ..] => Some(ctx.reason(&copies[winner], &copies[second])),
            _ => None,
        };
        for (n, k) in group.kept.iter().enumerate() {
            let kept = kept_copy(&ctx, copies, group, k, reason.as_ref(), &lost_fonts, alone);
            if n == 0 {
                lead.push(kept);
            } else {
                others.push(kept);
            }
        }
        let Some(&winner) = group.ranked.first() else {
            continue;
        };
        let order: Vec<&Candidate> = group.ranked.iter().map(|&i| &copies[i]).collect();
        remove.extend(group.removed().map(|i| RemovedCopy {
            path: copies[i].path.clone(),
            reason: ctx.removal_reason(&copies[winner], &copies[i], &order),
        }));
        let winner = &copies[winner].path;
        keepers.extend(
            members
                .iter()
                .map(|&i| (copies[i].path.clone(), winner.clone())),
        );
        first.get_or_insert_with(|| (winner.clone(), reason));
    }
    let outcome = if several {
        KeeperOutcome::SeveralFonts
    } else if first.is_none() {
        KeeperOutcome::AllSystem
    } else if groups.iter().any(|g| g.keep_both) {
        KeeperOutcome::KeepBoth
    } else {
        KeeperOutcome::Keeper
    };
    let (keeper, reason) = first.unzip();
    lead.append(&mut others);
    Weighed {
        recommendation: KeeperRecommendation {
            outcome,
            keeper,
            reason: reason.flatten(),
            keep: lead,
            remove,
            my_languages: applied.status,
        },
        keepers,
    }
}

/// `k` as the answer names it. `alone`: it is the only copy of its group in
/// a set of several fonts.
fn kept_copy(
    ctx: &Ctx<'_>,
    copies: &[Candidate],
    group: &Group,
    k: &Kept,
    reason: Option<&KeeperReason>,
    lost_fonts: &HashMap<usize, Vec<String>>,
    alone: bool,
) -> KeptCopy {
    let elsewhere: HashSet<String> = group
        .kept
        .iter()
        .filter(|other| other.copy != k.copy)
        .flat_map(|other| ctx.full(&copies[other.copy]))
        .collect();
    let only: Vec<String> = ctx
        .full(&copies[k.copy])
        .into_iter()
        .filter(|l| !elsewhere.contains(l))
        .collect();
    let fonts = lost_fonts.get(&k.copy).cloned().unwrap_or_default();
    // The copies of a system font folder say that they are, also when they
    // draw differently: the policy never applies to them.
    let because = match k.because {
        KeptBecause::Policy if alone => KeptBecause::Drawing,
        because => because,
    };
    let sentence = match because {
        _ if alone => "Kept: it draws differently from the other copies of this name.".to_owned(),
        KeptBecause::Policy => reason.map_or_else(
            || "Kept: the only copy outside the system font folders.".to_owned(),
            |r| r.sentence.clone(),
        ),
        KeptBecause::System => {
            "Kept: in a system font folder; the policy never removes it.".to_owned()
        }
        KeptBecause::LastCopy => {
            format!(
                "Kept: its file is the last copy of {}.",
                words(fonts.clone())
            )
        }
        KeptBecause::Drawing => characters_sentence(k.characters.count),
        KeptBecause::Languages if only.is_empty() => {
            "Kept: it covers languages of yours the copy the rules chose does not.".to_owned()
        }
        KeptBecause::Languages => format!(
            "Kept: covers {}, the other copies kept do not.",
            ctx.names.list(&only)
        ),
    };
    KeptCopy {
        path: copies[k.copy].path.clone(),
        because,
        languages_only_here: only,
        fonts_only_here: fonts,
        characters_only_here: k.characters.clone(),
        sentence,
    }
}

/// Why the character guard keeps a copy.
pub(crate) fn characters_sentence(count: u32) -> String {
    format!("Kept: it has {count} characters the kept copy does not have.")
}

/// For each file path, the fonts (PostScript names) it holds, each with
/// every file of `files` that holds it.
pub fn holdings(files: &[SetFile]) -> HashMap<&str, Vec<HeldFont>> {
    holdings_where(files, |_| true)
}

/// [`holdings`] of the files that are a copy in one of `sets` only: a page
/// of sets does not pay for the whole library.
pub(crate) fn holdings_of<'a, 's>(
    files: &'a [SetFile],
    sets: impl IntoIterator<Item = &'s DuplicateSet>,
) -> HashMap<&'a str, Vec<HeldFont>> {
    let wanted: HashSet<&str> = sets
        .into_iter()
        .flat_map(|s| s.copies.iter().map(|c| c.path.as_str()))
        .collect();
    holdings_where(files, |path| wanted.contains(path))
}

fn holdings_where(
    files: &[SetFile],
    wanted: impl Fn(&str) -> bool,
) -> HashMap<&str, Vec<HeldFont>> {
    let names_of = |file: &SetFile| -> BTreeSet<String> {
        file.faces
            .iter()
            .map(|f| f.name.clone())
            .filter(|n| !n.is_empty())
            .collect()
    };
    let asked: Vec<(&str, BTreeSet<String>)> = files
        .iter()
        .filter(|f| wanted(&f.path))
        .map(|f| (f.path.as_str(), names_of(f)))
        .collect();
    let mut holders: HashMap<&str, Vec<String>> = asked
        .iter()
        .flat_map(|(_, names)| names.iter().map(|n| (n.as_str(), Vec::new())))
        .collect();
    for file in files {
        for (i, face) in file.faces.iter().enumerate() {
            // A file that names a font twice holds it once.
            if file.faces[..i].iter().any(|f| f.name == face.name) {
                continue;
            }
            if let Some(paths) = holders.get_mut(face.name.as_str()) {
                paths.push(file.path.clone());
            }
        }
    }
    asked
        .iter()
        .map(|(path, names)| {
            let held = names
                .iter()
                .map(|name| HeldFont {
                    holders: holders.get(name.as_str()).cloned().unwrap_or_default(),
                    name: name.clone(),
                })
                .collect();
            (*path, held)
        })
        .collect()
}

/// The candidates of a duplicate set, from its copies and their facts.
pub(crate) fn set_candidates(
    set: &DuplicateSet,
    held: &HashMap<&str, Vec<HeldFont>>,
    characters: &Characters,
) -> Vec<Candidate> {
    set.copies
        .iter()
        .map(|c| Candidate {
            path: c.path.clone(),
            version: c.version.clone(),
            format: format_from_extension(&c.path),
            in_library_folder: c.in_library_folder,
            system: c.system,
            facts: c.facts.clone(),
            holds: held.get(c.path.as_str()).cloned().unwrap_or_default(),
            characters: c.face.and_then(|f| characters.get(&f).cloned()),
        })
        .collect()
}

/// The faces of `sets` whose characters the guard weighs: those of files
/// that differ. Identical files have the same characters.
pub fn faces_to_weigh<'a>(sets: impl IntoIterator<Item = &'a DuplicateSet>) -> Vec<FaceId> {
    sets.into_iter()
        .filter(|s| s.level != DuplicateLevel::Identical)
        .flat_map(|s| s.copies.iter().filter_map(|c| c.face))
        .collect()
}

/// Sets each set's [`DuplicateSet::recommendation`] by `policy` and the
/// guards; the copies' `facts` must be filled when [`needs_facts`], and
/// `characters` holds the [`faces_to_weigh`].
pub fn apply_to_sets(
    sets: &mut [DuplicateSet],
    files: &[SetFile],
    characters: &Characters,
    policy: &KeeperPolicy,
    my_languages: &[String],
    names: &LanguageNames,
) {
    let held = holdings_of(files, sets.iter());
    for set in sets {
        let candidates = set_candidates(set, &held, characters);
        set.recommendation = Some(recommend(
            &candidates,
            &set.groups,
            policy,
            my_languages,
            names,
        ));
    }
}

/// Orders each group by `policy` and the guards: the keeper first, then the
/// other kept copies, each marked `keep`, then the copies recommended for
/// removal. A group's format and system mark come from `files` by path, the
/// facts from `facts` and the characters from `characters` by face. Which
/// copies draw alike is what the duplicate set of the name says
/// ([`name_groups`]), so both listings give one answer (E65.4).
pub fn apply_to_groups(
    groups: &mut [DuplicateGroup],
    files: &[SetFile],
    facts: &HashMap<FaceId, CopyFacts>,
    characters: &Characters,
    policy: &KeeperPolicy,
    my_languages: &[String],
    names: &LanguageNames,
) {
    let by_path: HashMap<&str, &SetFile> = files.iter().map(|f| (f.path.as_str(), f)).collect();
    let held = holdings(files);
    let names_of: HashSet<&str> = groups
        .iter()
        .filter(|g| g.kind == DuplicateKind::Near)
        .filter_map(|g| g.postscript_name.as_deref())
        .collect();
    let drawn = name_groups(files, &names_of.into_iter().map(str::to_owned).collect());
    for group in groups {
        let candidates: Vec<Candidate> = group
            .copies
            .iter()
            .map(|c| {
                let file = by_path.get(c.path.as_str());
                Candidate {
                    path: c.path.clone(),
                    version: c.version.clone(),
                    format: format_from_extension(&c.path),
                    in_library_folder: c.in_library_folder,
                    system: file.is_some_and(|f| f.system),
                    facts: c.face.and_then(|f| facts.get(&f).cloned()),
                    holds: held.get(c.path.as_str()).cloned().unwrap_or_default(),
                    characters: c.face.and_then(|f| characters.get(&f).cloned()),
                }
            })
            .collect();
        // The files of an exact group are one file: they draw alike.
        let alike = group
            .postscript_name
            .as_ref()
            .filter(|_| group.kind == DuplicateKind::Near)
            .and_then(|name| drawn.get(name))
            .map_or(&[][..], Vec::as_slice);
        let rec = recommend(&candidates, alike, policy, my_languages, names);
        let order: Vec<&str> = rec
            .keep
            .iter()
            .map(|k| k.path.as_str())
            .chain(rec.remove.iter().map(|r| r.path.as_str()))
            .collect();
        let at = |path: &str| order.iter().position(|p| *p == path).unwrap_or(order.len());
        group.copies.sort_by_key(|c| at(&c.path));
        for copy in &mut group.copies {
            copy.keep = rec.keep.iter().any(|k| k.path == copy.path);
        }
    }
}

/// The paths a recommendation keeps, with its keeper, to tell whether two
/// recommendations differ.
fn decision(rec: &KeeperRecommendation) -> (Option<&str>, BTreeSet<&str>) {
    (
        rec.keeper.as_deref(),
        rec.keep.iter().map(|k| k.path.as_str()).collect(),
    )
}

/// What `tried` would do over `sets` against `saved`; the copies' `facts`
/// must be filled when [`needs_facts`] for either policy.
pub fn preview(
    sets: &[DuplicateSet],
    files: &[SetFile],
    characters: &Characters,
    tried: &KeeperPolicy,
    saved: &KeeperPolicy,
    my_languages: &[String],
    names: &LanguageNames,
) -> KeeperPolicyPreview {
    let held = holdings_of(files, sets);
    let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
    let (mut with_keeper, mut keep_both, mut several_fonts, mut changed) = (0, 0, 0, 0);
    for set in sets {
        let candidates = set_candidates(set, &held, characters);
        let new = recommend(&candidates, &set.groups, tried, my_languages, names);
        let old = recommend(&candidates, &set.groups, saved, my_languages, names);
        match new.outcome {
            KeeperOutcome::Keeper => with_keeper += 1,
            KeeperOutcome::KeepBoth => keep_both += 1,
            KeeperOutcome::SeveralFonts => several_fonts += 1,
            KeeperOutcome::AllSystem => {}
        }
        if decision(&new) != decision(&old) {
            changed += 1;
        }
    }
    KeeperPolicyPreview {
        sets: count(sets.len()),
        with_keeper,
        keep_both,
        several_fonts,
        changed,
        my_languages: MyLanguagesStatus::of(my_languages),
        policy: Some(tried.normalized()),
    }
}

#[cfg(test)]
mod tests;
