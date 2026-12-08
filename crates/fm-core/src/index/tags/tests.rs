use std::path::PathBuf;

use fm_api::ErrorCode;
use fm_api::common::{FontFormat, Health};
use fm_api::library::SourceKind;
use fm_api::search::{FilterCount, Filters, SearchRequest};
use fm_api::{FaceId, FamilyId, SourceId, TagId};

use super::*;
use crate::parser::{ParsedFace, ParsedFile};
use crate::scanner::{FileHash, IndexedFile};

/// One file per face: (family, style).
const LIBRARY: &[(&str, &str)] = &[
    ("Roboto", "Regular"),
    ("Roboto", "Bold"),
    ("Inter", "Regular"),
    ("Source Serif", "Regular"),
];

fn file(family: &str, style: &str) -> IndexedFile {
    let mut face = ParsedFace::empty(0, Health::Ok);
    face.family = Some(family.to_owned());
    face.subfamily = Some(style.to_owned());
    face.postscript_name = Some(format!("{}-{style}", family.replace(' ', "")));
    face.weight = Some(400);
    face.width = Some(5);
    IndexedFile {
        path: PathBuf::from(format!("/fonts/{}-{style}.ttf", family.replace(' ', ""))),
        size: 1000,
        modified: None,
        hash: FileHash::from([7; 32]),
        parsed: ParsedFile {
            format: Some(FontFormat::Ttf),
            health: Health::Ok,
            faces: vec![face],
        },
        gone: false,
    }
}

fn library() -> (Index, SourceId) {
    let mut index = Index::open_in_memory().expect("open");
    let source = index
        .add_source("/fonts", SourceKind::Watched)
        .expect("source")
        .id;
    let files: Vec<_> = LIBRARY.iter().map(|(f, s)| file(f, s)).collect();
    index.persist_files(source, &files).expect("persist");
    (index, source)
}

fn face(index: &Index, postscript: &str) -> FaceId {
    index
        .conn
        .query_row(
            "SELECT id FROM face WHERE postscript_name = ?1",
            [postscript],
            |r| r.get(0),
        )
        .map(FaceId)
        .expect("face id")
}

fn tag(index: &mut Index, faces: &[FaceId], names: &[&str]) -> FmResult<Vec<Tag>> {
    index.tag_faces(&TagFacesRequest {
        families: Vec::new(),
        faces: faces.to_vec(),
        tags: names.iter().map(|n| (*n).to_owned()).collect(),
    })
}

fn untag(index: &mut Index, faces: &[FaceId], tags: &[TagId]) -> FmResult<()> {
    index.untag_faces(&UntagFacesRequest {
        faces: faces.to_vec(),
        tags: tags.to_vec(),
    })
}

/// The tags as `name count`, in list order.
fn names(index: &Index) -> Vec<String> {
    index
        .tags()
        .expect("tags")
        .iter()
        .map(|t| format!("{} {}", t.name, t.face_count))
        .collect()
}

/// Family names a search with `filters` returns, A to Z.
fn families(index: &Index, filters: Filters) -> Vec<String> {
    let mut out: Vec<String> = index
        .search(&SearchRequest {
            filters,
            ..SearchRequest::default()
        })
        .expect("search")
        .families
        .into_iter()
        .map(|h| h.family.name)
        .collect();
    out.sort();
    out
}

fn count<T: PartialEq>(list: &[FilterCount<T>], value: &T) -> u32 {
    list.iter()
        .find(|c| &c.value == value)
        .map_or(0, |c| c.count)
}

/// (favorite, rating, notes) of a face; `None` when it has no row.
fn meta(index: &Index, face: FaceId) -> Option<(bool, Option<u8>, Option<String>)> {
    index
        .conn
        .query_row(
            "SELECT favorite, rating, notes FROM user_meta WHERE face_id = ?1",
            [face.0],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .expect("meta")
}

#[test]
fn tags_are_created_reused_without_regard_to_case_and_listed_a_to_z() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    let inter = face(&index, "Inter-Regular");

    let made = tag(
        &mut index,
        &[regular, bold],
        &["  Display ", "headline", ""],
    )
    .expect("tag");
    assert_eq!(
        made.iter()
            .map(|t| (t.name.as_str(), t.face_count))
            .collect::<Vec<_>>(),
        [("Display", 2), ("headline", 2)]
    );
    // "display" is the same tag; "Brand" is new. Tagging twice keeps one row.
    let again = tag(
        &mut index,
        &[inter, regular],
        &["display", "Brand", "BRAND"],
    )
    .expect("tag");
    assert_eq!(again[0].id, made[0].id);
    assert_eq!(again[0].name, "Display");
    assert_eq!(again.len(), 2);
    assert_eq!(names(&index), ["Brand 2", "Display 3", "headline 2"]);
}

/// `tag.name` is `COLLATE NOCASE`, which folds A–Z only: names that differ
/// in the case of other letters are different tags (the UI relies on it).
#[test]
fn names_that_differ_beyond_ascii_case_are_different_tags() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let inter = face(&index, "Inter-Regular");
    let upper = tag(&mut index, &[regular], &["Äb"]).expect("tag")[0].id;
    let lower = tag(&mut index, &[inter], &["äb"]).expect("tag")[0].id;
    assert_ne!(upper, lower);
    assert_eq!(names(&index).len(), 2);
    untag(&mut index, &[inter], &[lower]).expect("untag");
    assert_eq!(names(&index), ["Äb 1"]);
}

#[test]
fn untagging_removes_the_tag_from_the_faces_and_drops_an_unused_tag() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    let made = tag(&mut index, &[regular, bold], &["display", "brand"]).expect("tag");
    let (display, brand) = (made[0].id, made[1].id);

    untag(&mut index, &[regular], &[display]).expect("untag");
    assert_eq!(names(&index), ["brand 2", "display 1"]);
    // Untagging a face that lacks the tag changes nothing.
    untag(&mut index, &[regular], &[display]).expect("again");
    untag(&mut index, &[bold], &[display, brand]).expect("untag");
    // `display` is on no face: autocomplete no longer offers it.
    assert_eq!(names(&index), ["brand 1"]);
    assert_eq!(
        untag(&mut index, &[regular], &[display]).map_err(|e| e.code()),
        Err(ErrorCode::NotFound)
    );
}

#[test]
fn bad_tag_requests_are_refused_and_change_nothing() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let code = |r: FmResult<Vec<Tag>>| r.map(|_| ()).map_err(|e| e.code());
    assert_eq!(
        code(tag(&mut index, &[regular], &["  ", ""])),
        Err(ErrorCode::InvalidRequest)
    );
    assert_eq!(
        code(tag(&mut index, &[], &["display"])),
        Err(ErrorCode::InvalidRequest)
    );
    // An unknown face fails the whole request: the known one is not tagged.
    assert_eq!(
        code(tag(&mut index, &[regular, FaceId(9999)], &["display"])),
        Err(ErrorCode::NotFound)
    );
    assert!(names(&index).is_empty());
    assert_eq!(
        untag(&mut index, &[FaceId(9999)], &[]).map_err(|e| e.code()),
        Err(ErrorCode::NotFound)
    );
}

#[test]
fn tag_counts_leave_out_gone_files_and_paused_sources() {
    let (mut index, source) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    tag(&mut index, &[regular, bold], &["display"]).expect("tag");
    index
        .conn
        .execute(
            "UPDATE font_file SET gone = 1 WHERE path LIKE '%Roboto-Bold%'",
            [],
        )
        .expect("gone");
    assert_eq!(names(&index), ["display 1"]);
    index.set_source_paused(source, true).expect("pause");
    assert_eq!(names(&index), ["display 0"]);
}

#[test]
fn favorite_rating_and_notes_are_set_kept_and_cleared() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let inter = face(&index, "Inter-Regular");
    assert_eq!(meta(&index, regular), None);

    let update = |favorite, rating, notes: Option<&str>| UserMetaUpdate {
        families: Vec::new(),
        faces: vec![regular, inter],
        favorite,
        rating,
        notes: notes.map(str::to_owned),
    };
    index
        .update_user_meta(&update(Some(true), Some(4), Some("Client logo")))
        .expect("set");
    assert_eq!(
        meta(&index, inter),
        Some((true, Some(4), Some("Client logo".into())))
    );
    // Fields left out stay.
    index
        .update_user_meta(&update(None, Some(5), None))
        .expect("rate");
    assert_eq!(
        meta(&index, regular),
        Some((true, Some(5), Some("Client logo".into())))
    );
    // 0 stars and empty notes clear; false unfavorites.
    index
        .update_user_meta(&update(Some(false), Some(0), Some("")))
        .expect("clear");
    assert_eq!(meta(&index, regular), Some((false, None, None)));
}

#[test]
fn bad_user_meta_updates_are_refused_and_change_nothing() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let code = |index: &mut Index, faces: Vec<FaceId>, rating| {
        index
            .update_user_meta(&UserMetaUpdate {
                families: Vec::new(),
                faces,
                favorite: Some(true),
                rating,
                notes: None,
            })
            .map_err(|e| e.code())
    };
    assert_eq!(
        code(&mut index, vec![regular], Some(6)),
        Err(ErrorCode::InvalidRequest)
    );
    assert_eq!(
        code(&mut index, vec![regular, FaceId(9999)], Some(3)),
        Err(ErrorCode::NotFound)
    );
    assert_eq!(meta(&index, regular), None);
}

#[test]
fn tags_favorites_and_ratings_filter_and_count_as_soon_as_they_change() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let inter = face(&index, "Inter-Regular");
    // Search once first, so the cached rows must follow the writes below.
    assert_eq!(families(&index, Filters::default()).len(), 3);

    let display = tag(&mut index, &[regular, inter], &["display"]).expect("tag")[0].id;
    let set = |index: &mut Index, face, favorite, rating| {
        index
            .update_user_meta(&UserMetaUpdate {
                families: Vec::new(),
                faces: vec![face],
                favorite: Some(favorite),
                rating: Some(rating),
                notes: None,
            })
            .expect("meta");
    };
    set(&mut index, regular, true, 5);
    set(&mut index, inter, false, 2);

    let by_tag = Filters {
        tags: vec![display],
        ..Filters::default()
    };
    assert_eq!(families(&index, by_tag), ["Inter", "Roboto"]);
    let favorites = Filters {
        favorite: Some(true),
        ..Filters::default()
    };
    assert_eq!(families(&index, favorites), ["Roboto"]);
    let three_stars = Filters {
        min_rating: Some(3),
        ..Filters::default()
    };
    assert_eq!(families(&index, three_stars), ["Roboto"]);

    let counts = index
        .search(&SearchRequest::default())
        .expect("search")
        .counts
        .expect("counts");
    assert_eq!(count(&counts.tags, &display), 2);
    assert_eq!(count(&counts.favorite, &true), 1);
    assert_eq!(count(&counts.favorite, &false), 3);
    assert_eq!(count(&counts.min_rating, &2), 2);
    assert_eq!(count(&counts.min_rating, &5), 1);

    // Text search finds the tag name too.
    let found = index
        .search(&SearchRequest {
            query: "display".into(),
            ..SearchRequest::default()
        })
        .expect("search");
    assert_eq!(found.total, 2);

    untag(&mut index, &[inter], &[display]).expect("untag");
    set(&mut index, regular, false, 0);
    let counts = index
        .search(&SearchRequest::default())
        .expect("search")
        .counts
        .expect("counts");
    assert_eq!(count(&counts.tags, &display), 1);
    assert_eq!(count(&counts.favorite, &true), 0);
    assert_eq!(count(&counts.min_rating, &3), 0);
}

#[test]
fn tag_faces_tags_every_face_of_a_family() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    let inter = face(&index, "Inter-Regular");
    // A family's id is the id of its first face.
    let roboto = FamilyId(regular.0);

    let made = index
        .tag_faces(&TagFacesRequest {
            faces: vec![inter],
            tags: vec!["Sans".to_owned()],
            families: vec![roboto],
        })
        .expect("tag");
    assert_eq!(made[0].face_count, 3, "Inter and both Roboto faces");
    assert_eq!(names(&index), ["Sans 3"]);
    let carried = index
        .selection_tags(&[regular, bold, inter], &[])
        .expect("selection");
    assert!(carried.tags.iter().all(|t| t.all));

    // Only a family, no faces: still every face of it.
    index
        .tag_faces(&TagFacesRequest {
            faces: Vec::new(),
            tags: vec!["Grotesk".to_owned()],
            families: vec![roboto],
        })
        .expect("tag family only");
    assert_eq!(names(&index), ["Grotesk 2", "Sans 3"]);
}

#[test]
fn tag_faces_with_an_unknown_family_tags_nothing() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    let code = |r: FmResult<Vec<Tag>>| r.map(|_| ()).map_err(|e| e.code());
    // The second face of a family is not a family id.
    let req = |families: Vec<FamilyId>| TagFacesRequest {
        faces: vec![regular],
        tags: vec!["Sans".to_owned()],
        families,
    };
    assert_eq!(
        code(index.tag_faces(&req(vec![FamilyId(bold.0)]))),
        Err(ErrorCode::NotFound)
    );
    assert_eq!(
        code(index.tag_faces(&req(vec![FamilyId(9999)]))),
        Err(ErrorCode::NotFound)
    );
    assert!(names(&index).is_empty());
}

#[test]
fn selection_tags_count_the_faces_carrying_each_tag_and_tell_mixed_from_all() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    let inter = face(&index, "Inter-Regular");
    let serif = face(&index, "SourceSerif-Regular");
    tag(&mut index, &[regular, bold], &["Sans"]).expect("tag");
    tag(&mut index, &[bold], &["bold"]).expect("tag");
    tag(&mut index, &[serif], &["Serif"]).expect("tag");

    // Roboto as a family plus Inter, and Regular named twice: three faces.
    let got = index
        .selection_tags(&[regular, inter], &[FamilyId(regular.0)])
        .expect("selection");
    assert_eq!(got.faces, [regular, inter, bold]);
    let shown: Vec<(String, u32, bool)> = got
        .tags
        .iter()
        .map(|t| (index_name(&index, t.tag), t.face_count, t.all))
        .collect();
    // A to Z; Serif is on none of them and is left out.
    assert_eq!(
        shown,
        [("bold".into(), 1, false), ("Sans".into(), 2, false)]
    );

    let both = index
        .selection_tags(&[regular, bold], &[])
        .expect("selection");
    let sans = both.tags.iter().find(|t| t.face_count == 2).expect("Sans");
    assert!(sans.all);

    let empty = index.selection_tags(&[], &[]).expect("empty");
    assert!(empty.faces.is_empty() && empty.tags.is_empty());
    assert_eq!(
        index
            .selection_tags(&[FaceId(9999)], &[])
            .map(|_| ())
            .map_err(|e| e.code()),
        Err(ErrorCode::NotFound)
    );
}

fn index_name(index: &Index, id: TagId) -> String {
    index
        .tags()
        .expect("tags")
        .into_iter()
        .find(|t| t.id == id)
        .map(|t| t.name)
        .expect("tag")
}

/// The rating of each family `list_families` gives, by name, A to Z.
fn family_ratings(index: &Index) -> Vec<(String, Option<u8>)> {
    index
        .list_families(&fm_api::library::ListFamiliesRequest::default())
        .expect("list")
        .items
        .into_iter()
        .map(|f| (f.name, f.rating))
        .collect()
}

fn rate(
    index: &mut Index,
    faces: Vec<FaceId>,
    families: Vec<FamilyId>,
    rating: u8,
) -> FmResult<Vec<FaceId>> {
    index.update_user_meta(&UserMetaUpdate {
        faces,
        families,
        rating: Some(rating),
        ..UserMetaUpdate::default()
    })
}

#[test]
fn rating_a_family_rates_every_face_it_has_with_the_named_faces() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    let inter = face(&index, "Inter-Regular");
    let serif = face(&index, "SourceSerif-Regular");
    let roboto = FamilyId(regular.0);
    // Search once first, so the cached rows must follow the write.
    assert_eq!(family_ratings(&index)[1], ("Roboto".into(), None));

    let changed = rate(&mut index, vec![inter], vec![roboto], 4).expect("rate");
    assert_eq!(changed, [inter, regular, bold]);
    for f in [regular, bold, inter] {
        assert_eq!(meta(&index, f).and_then(|m| m.1), Some(4), "{f:?}");
    }
    assert_eq!(meta(&index, serif), None);
    assert_eq!(
        family_ratings(&index),
        [
            ("Inter".into(), Some(4)),
            ("Roboto".into(), Some(4)),
            ("Source Serif".into(), None)
        ]
    );
    let family = index.family(roboto).expect("family");
    assert_eq!(family.summary.rating, Some(4));
    assert!(family.faces.iter().all(|f| f.rating == Some(4)));
    let counts = index
        .search(&SearchRequest::default())
        .expect("search")
        .counts
        .expect("counts");
    assert_eq!(count(&counts.min_rating, &4), 2); // Inter and Roboto
    assert_eq!(count(&counts.min_rating, &5), 0);

    // 0 through the family clears every face of it.
    rate(&mut index, Vec::new(), vec![roboto], 0).expect("clear");
    assert_eq!(meta(&index, regular).and_then(|m| m.1), None);
    assert_eq!(meta(&index, bold).and_then(|m| m.1), None);
    assert_eq!(meta(&index, inter).and_then(|m| m.1), Some(4));
}

#[test]
fn a_family_shows_the_highest_rating_of_its_faces() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let bold = face(&index, "Roboto-Bold");
    rate(&mut index, vec![regular], Vec::new(), 2).expect("rate");
    rate(&mut index, vec![bold], Vec::new(), 5).expect("rate");
    assert_eq!(family_ratings(&index)[1], ("Roboto".into(), Some(5)));
    rate(&mut index, vec![bold], Vec::new(), 0).expect("clear");
    assert_eq!(family_ratings(&index)[1], ("Roboto".into(), Some(2)));
    let faces = index.family(FamilyId(regular.0)).expect("family").faces;
    let ratings: Vec<_> = faces.iter().map(|f| (f.id, f.rating)).collect();
    assert_eq!(ratings, [(regular, Some(2)), (bold, None)]);
}

#[test]
fn a_family_rating_with_an_unknown_family_or_face_writes_nothing() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let inter = face(&index, "Inter-Regular");
    let roboto = FamilyId(regular.0);
    let bold = face(&index, "Roboto-Bold");
    // A face id that is not a family's id is not a family.
    let refused = rate(&mut index, vec![inter], vec![roboto, FamilyId(bold.0)], 3);
    assert_eq!(refused.map_err(|e| e.code()), Err(ErrorCode::NotFound));
    let refused = rate(&mut index, vec![FaceId(9999)], vec![roboto], 3);
    assert_eq!(refused.map_err(|e| e.code()), Err(ErrorCode::NotFound));
    let refused = rate(&mut index, Vec::new(), vec![roboto], 6);
    assert_eq!(
        refused.map_err(|e| e.code()),
        Err(ErrorCode::InvalidRequest)
    );
    for f in [regular, inter, bold] {
        assert_eq!(meta(&index, f), None, "{f:?}");
    }
    // Naming neither changes nothing, as before families could be named.
    assert_eq!(
        rate(&mut index, Vec::new(), Vec::new(), 3).expect("empty"),
        []
    );
    assert!(family_ratings(&index).iter().all(|(_, r)| r.is_none()));
}

#[test]
fn families_sort_by_rating_highest_first_unrated_last_ties_by_name() {
    use fm_api::library::{FamilyOrder, FamilySortKey, ListFamiliesRequest};
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let inter = face(&index, "Inter-Regular");
    rate(&mut index, vec![inter], Vec::new(), 3).expect("rate");
    rate(&mut index, Vec::new(), vec![FamilyId(regular.0)], 3).expect("rate");
    let order = Some(FamilyOrder {
        by: FamilySortKey::Rating,
        descending: true,
        seed: 0,
    });
    let searched: Vec<String> = index
        .search(&SearchRequest {
            order,
            ..SearchRequest::default()
        })
        .expect("search")
        .families
        .into_iter()
        .map(|h| h.family.name)
        .collect();
    assert_eq!(searched, ["Inter", "Roboto", "Source Serif"]);
    rate(&mut index, vec![regular], Vec::new(), 5).expect("rate");
    let listed: Vec<String> = index
        .list_families(&ListFamiliesRequest {
            order,
            ..ListFamiliesRequest::default()
        })
        .expect("list")
        .items
        .into_iter()
        .map(|f| f.name)
        .collect();
    assert_eq!(listed, ["Roboto", "Inter", "Source Serif"]);
}

#[test]
fn a_face_indexed_later_into_a_rated_family_is_unrated() {
    let (mut index, source) = library();
    let regular = face(&index, "Roboto-Regular");
    let roboto = FamilyId(regular.0);
    rate(&mut index, Vec::new(), vec![roboto], 4).expect("rate");
    let mut files: Vec<_> = LIBRARY.iter().map(|(f, s)| file(f, s)).collect();
    files.push(file("Roboto", "Italic"));
    index.persist_files(source, &files).expect("persist");
    let italic = face(&index, "Roboto-Italic");
    assert_eq!(meta(&index, italic), None);
    let family = index.family(roboto).expect("family");
    assert_eq!(family.summary.rating, Some(4));
    let rating = |id| family.faces.iter().find(|f| f.id == id).map(|f| f.rating);
    assert_eq!(rating(italic), Some(None));
    assert_eq!(rating(regular), Some(Some(4)));
}

/// A rating or a favorite mark changes the rows of its faces where they
/// are: no other row is read again (2 s for 55,000 faces, for one star).
#[test]
fn a_rating_changes_its_rows_in_place_and_reads_no_other_row_again() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    assert_eq!(families(&index, Filters::default()).len(), 3);
    let rows = index.search_rows_place();
    let rated = |min| Filters {
        min_rating: Some(min),
        ..Filters::default()
    };
    let favorites = || Filters {
        favorite: Some(true),
        ..Filters::default()
    };
    let set = |index: &mut Index, favorite, rating| {
        index
            .update_user_meta(&UserMetaUpdate {
                families: Vec::new(),
                faces: vec![regular],
                favorite,
                rating,
                notes: None,
            })
            .expect("meta");
    };

    set(&mut index, None, Some(4));
    assert_eq!(families(&index, rated(4)), ["Roboto"]);
    assert!(families(&index, favorites()).is_empty(), "left as it was");
    set(&mut index, Some(true), None);
    assert_eq!(families(&index, favorites()), ["Roboto"]);
    assert_eq!(families(&index, rated(4)), ["Roboto"], "left as it was");
    set(&mut index, None, Some(0));
    assert!(families(&index, rated(1)).is_empty(), "0 clears the rating");
    assert_eq!(
        index.search_rows_place(),
        rows,
        "the rows were not read again"
    );

    // A change the rows had not read yet is still read: the write does not
    // mark stale rows as current.
    index
        .conn
        .execute("UPDATE source SET paused = 1", [])
        .expect("pause");
    set(&mut index, None, Some(5));
    assert!(families(&index, Filters::default()).is_empty());
}

/// A tag and a family note change the rows of their faces where they are:
/// no other row is read again. A deleted tag is the exception.
#[test]
fn a_tag_and_a_note_change_their_rows_in_place() {
    let (mut index, _) = library();
    let regular = face(&index, "Roboto-Regular");
    let inter = face(&index, "Inter-Regular");
    assert_eq!(families(&index, Filters::default()).len(), 3);
    let rows = index.search_rows_place();
    let found = |index: &Index, query: &str| {
        index
            .search(&SearchRequest {
                query: query.into(),
                ..SearchRequest::default()
            })
            .expect("search")
    };

    let poster = tag(&mut index, &[regular, inter], &["Poster Type"]).expect("tag")[0].id;
    let by_tag = Filters {
        tags: vec![poster],
        ..Filters::default()
    };
    assert_eq!(families(&index, by_tag.clone()), ["Inter", "Roboto"]);
    let hits = found(&index, "poster");
    assert_eq!(hits.total, 2, "the new tag's name is searched");
    assert!(
        hits.families
            .iter()
            .all(|h| h.family.tags.contains(&"Poster Type".to_owned())),
        "the family rows name the new tag"
    );
    let counts = found(&index, "").counts.expect("counts");
    assert_eq!(count(&counts.tags, &poster), 2);

    // A second tag, so that taking the first off Inter deletes no tag.
    untag(&mut index, &[inter], &[poster]).expect("untag");
    assert_eq!(families(&index, by_tag.clone()), ["Roboto"]);
    assert_eq!(found(&index, "poster").total, 1);

    let roboto = found(&index, "roboto").families[0].family.id;
    index
        .update_family_notes(&fm_api::organization::FamilyNotesUpdate {
            family: roboto,
            notes: "for the annual report".into(),
        })
        .expect("notes");
    assert_eq!(
        found(&index, "roboto").families[0].family.notes.as_deref(),
        Some("for the annual report")
    );
    assert_eq!(
        index.search_rows_place(),
        rows,
        "the rows were not read again"
    );

    // The last face loses the tag: the tag is deleted, and no filter value
    // of it stays behind.
    untag(&mut index, &[regular], &[poster]).expect("untag");
    assert!(families(&index, by_tag).is_empty());
    let counts = found(&index, "").counts.expect("counts");
    assert!(
        counts.tags.iter().all(|c| c.value != poster),
        "{:?}",
        counts.tags
    );
}
