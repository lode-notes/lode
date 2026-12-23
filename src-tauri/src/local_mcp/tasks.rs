use super::{edit::{Edit, SOURCE_CHANGED}, outline::line_starts, vault::note_revision};
use chrono::NaiveDate;
use pulldown_cmark::{Event, Options, Parser};
use serde::{Deserialize, Serialize};
use std::ops::Range;

pub(super) fn date(value: &str) -> Option<NaiveDate> {
    let day = NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()?;
    (value.len() == 10 && !value.starts_with("0000") && day.format("%Y-%m-%d").to_string() == value)
        .then_some(day)
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum TaskStatus {
    Open,
    Done,
    All,
}

struct Task<'a> {
    marker: usize,
    line: usize,
    text: &'a str,
    done: bool,
}

pub(super) struct IndexedTask {
    pub line: usize,
    pub text: Range<usize>,
    pub done: bool,
    pub due: Option<NaiveDate>,
    pub scheduled: Option<NaiveDate>,
    pub start: Option<NaiveDate>,
    pub owner: Option<String>,
    pub project: Option<String>,
}

fn tasks<'a>(source: &'a str, lines: &'a [usize]) -> impl Iterator<Item = Task<'a>> + 'a {
    let without_bom = source.strip_prefix('\u{feff}').unwrap_or(source);
    let prefix = source.len() - without_bom.len();
    Parser::new_ext(
        without_bom,
        Options::ENABLE_TASKLISTS | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS,
    )
    .into_offset_iter()
    .filter_map(move |(event, range)| {
        let Event::TaskListMarker(done) = event else {
            return None;
        };
        let line = lines.partition_point(|&offset| offset <= range.start + prefix);
        let text = source
            .get(range.end + prefix..lines.get(line).copied().unwrap_or(source.len()))?
            .trim_end_matches(['\r', '\n'])
            .trim_start();
        Some(Task {
            marker: range.start + prefix + 1,
            line,
            text,
            done,
        })
    })
}

fn task_date<'a>(text: &'a str, field: &str, symbol: &str) -> Option<&'a str> {
    text.split_once(symbol)
        .map(|(_, rest)| rest.trim_start())
        .or_else(|| text.split_once(field).map(|(_, rest)| rest.trim_start()))
        .and_then(|value| value.get(..10))
        .filter(|value| date(value).is_some())
}

fn field(text: &str, name: &str) -> Option<String> {
    let (_, rest) = text.split_once(name)?;
    let rest = rest.trim_start();
    let value = if let Some(link) = rest.strip_prefix("[[") {
        link.split_once("]]")?.0.split('|').next()?
    } else {
        rest.split(['[', ']', '(', ')', '📅', '⏳', '🛫']).next()?.trim()
    };
    (!value.is_empty()).then(|| value.to_owned())
}

pub(super) fn indexed(source: &str, lines: &[usize]) -> Vec<IndexedTask> {
    tasks(source, lines).map(|task| {
        let end_of_line = lines.get(task.line).copied().unwrap_or(source.len());
        let end = source[..end_of_line].trim_end_matches(['\r', '\n']).len();
        IndexedTask {
            line: task.line, text: end - task.text.len()..end, done: task.done,
            due: task_date(task.text, "due::", "📅").and_then(date),
            scheduled: task_date(task.text, "scheduled::", "⏳").and_then(date),
            start: task_date(task.text, "start::", "🛫").and_then(date),
            owner: field(task.text, "owner::"), project: field(task.text, "project::"),
        }
    }).collect()
}

pub(super) fn update(
    source: &str,
    revision: String,
    line: usize,
    done: bool,
) -> Result<Edit, &'static str> {
    if note_revision(source) != revision {
        return Err(SOURCE_CHANGED);
    }
    let lines = line_starts(source);
    let task = tasks(source, &lines)
        .find(|task| task.line == line)
        .ok_or("No saved task was found on that line.")?;
    if task.done == done {
        return Err("The task already has that completion state.");
    }
    // Show the full task line in the review panel. The revision and offset distinguish
    // identical checkboxes or repeated task titles in the same note.
    let start = lines[line - 1];
    let end = lines.get(line).copied().unwrap_or(source.len());
    let old = source[start..end].trim_end_matches(['\r', '\n']);
    let mut new = old.to_owned();
    new.replace_range(
        task.marker - start..task.marker - start + 1,
        if done { "x" } else { " " },
    );
    Edit::at(source, revision, start, old.to_owned(), new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_mcp_task_edits_target_the_saved_line_and_ignore_code() {
        let markdown = "# Tasks\r\n- [ ] Same 📅 2026-12-23\r\n- [ ] Same 📅 2026-12-23\r\n```md\r\n- [ ] Example\r\n```\r\n";
        let lines = line_starts(markdown);
        let listed: Vec<_> = tasks(markdown, &lines).collect();
        assert_eq!(listed.len(), 2);
        assert_eq!(task_date(listed[0].text, "due::", "📅"), Some("2026-12-23"));
        assert!(update(markdown, note_revision(markdown), 5, true).is_err());
        let updated = update(markdown, note_revision(markdown), 3, true)
            .unwrap()
            .apply(markdown.into())
            .unwrap();
        assert!(updated.contains("- [ ] Same 📅 2026-12-23\r\n- [x] Same 📅 2026-12-23"));
        let reopened = update(&updated, note_revision(&updated), 3, false)
            .unwrap()
            .apply(updated)
            .unwrap();
        assert_eq!(reopened, markdown);
    }
}
