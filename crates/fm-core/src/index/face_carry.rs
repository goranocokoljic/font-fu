//! What the user gave a face follows it to a new file (E62.6, ADR 0014):
//! when a catalog family is updated, its old files go to the trash and the
//! new files are indexed as new faces. Each new face takes over what the
//! user put on the old face with the same PostScript name.
//!
//! - **Joined:** tags, manual collections and project sets. The old face
//!   keeps them too: it stays in the index as a face whose file is gone
//!   (ADR 0004), and has them back when the user restores its file.
//! - **Filled:** favorite, rating, the face's license and seats, notes, for
//!   a new face that has none of its own (a sidecar may have given it some).
//! - **Moved:** the Quick Collection place. The list shows visible faces
//!   only, so the old face's place goes to the new one.

use fm_api::FaceId;
use rusqlite::{OptionalExtension, params};

use super::{Index, db_error};
use crate::error::FmResult;

/// A face's names, for matching an old face with a new one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FaceNames {
    /// The face.
    pub face: FaceId,
    /// Its PostScript name.
    pub postscript_name: String,
    /// Its family and style as a person reads them (`Lato Bold Italic`).
    pub name: String,
}

impl Index {
    /// The names of `faces`, in request order; an unknown face is left out.
    pub fn face_names(&self, faces: &[FaceId]) -> FmResult<Vec<FaceNames>> {
        let mut stmt = self
            .conn
            .prepare_cached(
                "SELECT postscript_name,
                        coalesce(nullif(typographic_family, ''), family), subfamily
                 FROM face WHERE id = ?1",
            )
            .map_err(|e| db_error(&e))?;
        let mut out = Vec::with_capacity(faces.len());
        for &face in faces {
            let row: Option<(String, String, String)> = stmt
                .query_row([face.0], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .optional()
                .map_err(|e| db_error(&e))?;
            if let Some((postscript_name, family, style)) = row {
                let name = if style.trim().is_empty() {
                    family
                } else {
                    format!("{family} {style}")
                };
                out.push(FaceNames {
                    face,
                    postscript_name,
                    name,
                });
            }
        }
        Ok(out)
    }

    /// Each `(old, new)` pair: the new face takes over what the user put on
    /// the old one (see the [module](self)), in one transaction. Answers the
    /// new faces that changed.
    pub fn carry_face_meta(&mut self, pairs: &[(FaceId, FaceId)]) -> FmResult<Vec<FaceId>> {
        let tx = self.conn.transaction().map_err(|e| db_error(&e))?;
        let mut changed = Vec::new();
        for &(old, new) in pairs {
            if old == new {
                continue;
            }
            let mut n = 0;
            for sql in [
                "INSERT OR IGNORE INTO face_tag (face_id, tag_id)
                 SELECT ?2, tag_id FROM face_tag WHERE face_id = ?1",
                "INSERT OR IGNORE INTO collection_face (collection_id, face_id)
                 SELECT collection_face.collection_id, ?2 FROM collection_face
                 JOIN collection ON collection.id = collection_face.collection_id
                 WHERE collection_face.face_id = ?1 AND collection.is_smart = 0",
                "INSERT OR IGNORE INTO set_face (set_id, face_id)
                 SELECT set_id, ?2 FROM set_face WHERE face_id = ?1",
                "INSERT OR IGNORE INTO user_meta (face_id) SELECT ?2
                 WHERE EXISTS (SELECT 1 FROM user_meta WHERE face_id = ?1)",
                "UPDATE user_meta SET
                     favorite = max(favorite, (SELECT favorite FROM user_meta WHERE face_id = ?1)),
                     rating = coalesce(rating, (SELECT rating FROM user_meta WHERE face_id = ?1)),
                     license_type = CASE WHEN license_type IS NULL AND seats IS NULL
                         THEN (SELECT license_type FROM user_meta WHERE face_id = ?1)
                         ELSE license_type END,
                     seats = CASE WHEN license_type IS NULL AND seats IS NULL
                         THEN (SELECT seats FROM user_meta WHERE face_id = ?1)
                         ELSE seats END,
                     notes = coalesce(nullif(notes, ''),
                         (SELECT notes FROM user_meta WHERE face_id = ?1))
                 WHERE face_id = ?2 AND EXISTS (SELECT 1 FROM user_meta WHERE face_id = ?1)",
                "INSERT OR IGNORE INTO quick_face (face_id, position)
                 SELECT ?2, position FROM quick_face WHERE face_id = ?1",
                "DELETE FROM quick_face WHERE face_id = ?1
                 AND EXISTS (SELECT 1 FROM quick_face WHERE face_id = ?2)",
            ] {
                n += tx
                    .execute(sql, params![old.0, new.0])
                    .map_err(|e| db_error(&e))?;
            }
            if n > 0 {
                changed.push(new);
            }
        }
        tx.commit().map_err(|e| db_error(&e))?;
        changed.sort();
        changed.dedup();
        Ok(changed)
    }
}

#[cfg(test)]
mod tests;
