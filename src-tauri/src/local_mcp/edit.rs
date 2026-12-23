use super::{
    outline::line_starts,
    vault::{note_revision, NOTE_BYTES},
};
use serde::Serialize;

const MAX_EDIT_BYTES: usize = 8 * 1024;
pub(super) const SOURCE_CHANGED: &str = "The note changed. Read it again and submit a new edit.";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Edit {
    #[serde(skip)]
    revision: String,
    #[serde(skip)]
    offset: usize,
    old_text: String,
    new_text: String,
    line: usize,
    column: usize,
}

impl Edit {
    pub fn new(
        source: &str,
        revision: String,
        old_text: String,
        new_text: String,
    ) -> Result<Self, &'static str> {
        if old_text.is_empty() { return Err("Old text is required."); }
        if note_revision(source) != revision { return Err(SOURCE_CHANGED); }
        let offset = source.find(&old_text).ok_or("The old text could not be found in the note.")?;
        let next = offset + old_text.chars().next().unwrap().len_utf8();
        if source[next..].contains(&old_text) {
            return Err("The old text occurs more than once. Include more surrounding text.");
        }
        Self::at(source, revision, offset, old_text, new_text)
    }

    pub fn at(source: &str, revision: String, offset: usize, old_text: String, new_text: String) -> Result<Self, &'static str> {
        if old_text.is_empty()
            || old_text == new_text
            || old_text.len() + new_text.len() > MAX_EDIT_BYTES
            || old_text.contains('\0')
            || new_text.contains('\0')
        {
            return Err(
                "Provide distinct old and new text up to 8 KiB combined. Old text is required.",
            );
        }
        if note_revision(source) != revision {
            return Err(SOURCE_CHANGED);
        }
        if !source.get(offset..).is_some_and(|tail| tail.starts_with(&old_text)) { return Err(SOURCE_CHANGED); }
        if source.len() - old_text.len() + new_text.len() > NOTE_BYTES {
            return Err("The updated note would exceed the 512 KiB limit.");
        }
        let lines = line_starts(source);
        let line = lines.partition_point(|&start| start <= offset);
        let column = source[lines[line - 1]..offset].chars().count() + 1;
        Ok(Self {
            revision,
            offset,
            old_text,
            new_text,
            line,
            column,
        })
    }

    pub fn apply(&self, mut source: String) -> Result<String, &'static str> {
        if note_revision(&source) != self.revision {
            return Err(SOURCE_CHANGED);
        }
        source.replace_range(
            self.offset..self.offset + self.old_text.len(),
            &self.new_text,
        );
        Ok(source)
    }
}
