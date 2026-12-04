use std::path::PathBuf;

use fm_api::common::{FontFormat, Health};
use fm_api::library::SourceKind;

use super::*;
use crate::parser::{ParsedFace, ParsedFile};
use crate::scanner::{FileHash, IndexedFile};

fn file(name: &str, family: &str, style: &str, hash: u8) -> IndexedFile {
    let mut face = ParsedFace::empty(0, Health::Ok);
    face.family = Some(family.to_owned());
    face.subfamily = Some(style.to_owned());
    face.postscript_name = Some(format!("{family}-{style}"));
    face.weight = Some(400);
    face.width = Some(5);
    IndexedFile {
        path: PathBuf::from(format!("/fonts/{name}")),
        size: 1000,
        modified: None,
        hash: FileHash::from([hash; 32]),
        parsed: ParsedFile {
            format: Some(FontFormat::Ttf),
            health: Health::Ok,
            faces: vec![face],
        },
        gone: false,
    }
}

fn face(index: &Index, path: &str) -> FaceId {
    index
        .conn
        .query_row(
            "SELECT face.id FROM face JOIN font_file ON font_file.id = face.file_id
             WHERE font_file.path = ?1",
            [path],
            |r| r.get(0),
        )
        .map(FaceId)
        .expect("face id")
}

/// An old Lato Bold with a tag, a manual collection, a smart collection, a
/// rating, notes and a Quick Collection place; a new Lato Bold with none.
fn library() -> (Index, FaceId, FaceId, FaceId) {
    let mut index = Index::open_in_memory().expect("open");
    let source = index
        .add_source("/fonts", SourceKind::Watched)
        .expect("source")
        .id;
    let files = [
        file("old/Lato-Bold.ttf", "Lato", "Bold", 1),
        file("new/Lato-Bold.ttf", "Lato", "Bold", 2),
        file("Other-Regular.ttf", "Other", "Regular", 3),
    ];
    index.persist_files(source, &files).expect("persist");
    let old = face(&index, "/fonts/old/Lato-Bold.ttf");
    let new = face(&index, "/fonts/new/Lato-Bold.ttf");
    let other = face(&index, "/fonts/Other-Regular.ttf");
    index
        .conn
        .execute_batch(&format!(
            "INSERT INTO tag (id, name) VALUES (1, 'headline');
             INSERT INTO face_tag (face_id, tag_id) VALUES ({o}, 1);
             INSERT INTO collection (id, name, is_smart) VALUES (1, 'Picks', 0), (2, 'Smart', 1);
             INSERT INTO collection_face (collection_id, face_id) VALUES (1, {o}), (2, {o});
             INSERT INTO user_meta (face_id, rating, favorite, notes) VALUES ({o}, 4, 1, 'for the poster');
             INSERT INTO quick_face (face_id, position) VALUES ({x}, 1), ({o}, 2);",
            o = old.0,
            x = other.0,
        ))
        .expect("seed");
    (index, old, new, other)
}

#[test]
fn the_new_face_takes_over_tags_collections_meta_and_the_quick_place() {
    let (mut index, old, new, other) = library();
    let changed = index.carry_face_meta(&[(old, new)]).expect("carry");
    assert_eq!(changed, vec![new]);
    let meta = index.face_meta(new).expect("meta");
    assert_eq!(
        meta.tags.values().cloned().collect::<Vec<_>>(),
        ["headline"]
    );
    assert_eq!(
        meta.collections.iter().copied().collect::<Vec<_>>(),
        [1],
        "manual only"
    );
    assert_eq!(meta.rating, Some(4));
    assert!(meta.favorite);
    assert_eq!(meta.notes.as_deref(), Some("for the poster"));
    // The old face keeps its own (it comes back with its file).
    assert_eq!(index.face_meta(old).expect("old").rating, Some(4));
    // The Quick Collection place moved to the new face, in its order.
    let order: Vec<u32> = index
        .conn
        .prepare("SELECT face_id FROM quick_face ORDER BY position")
        .expect("stmt")
        .query_map([], |r| r.get(0))
        .expect("rows")
        .collect::<Result<_, _>>()
        .expect("ids");
    assert_eq!(order, vec![other.0, new.0]);
}

#[test]
fn a_value_the_new_face_has_is_kept() {
    let (mut index, old, new, _) = library();
    index
        .conn
        .execute(
            "INSERT INTO user_meta (face_id, rating, notes) VALUES (?1, 2, 'mine')",
            [new.0],
        )
        .expect("own meta");
    index.carry_face_meta(&[(old, new)]).expect("carry");
    let meta = index.face_meta(new).expect("meta");
    assert_eq!(meta.rating, Some(2));
    assert_eq!(meta.notes.as_deref(), Some("mine"));
    assert!(meta.favorite, "favorite joins");
}

#[test]
fn a_face_with_nothing_to_carry_is_not_changed() {
    let (mut index, _, new, other) = library();
    index
        .conn
        .execute("DELETE FROM quick_face WHERE face_id = ?1", [other.0])
        .expect("unqueue");
    assert!(
        index
            .carry_face_meta(&[(other, new)])
            .expect("carry")
            .is_empty()
    );
}

#[test]
fn names_read_family_and_style() {
    let (index, old, _, _) = library();
    let names = index.face_names(&[old, FaceId(9999)]).expect("names");
    assert_eq!(names.len(), 1, "an unknown face is left out");
    assert_eq!(names[0].postscript_name, "Lato-Bold");
    assert_eq!(names[0].name, "Lato Bold");
}
