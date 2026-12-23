use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Workflow {
    name: String,
    title: String,
    argument: String,
    instructions: String,
}

pub(super) fn validate(workflows: &[Workflow]) -> Result<(), &'static str> {
    let key = |value: &str| {
        !value.is_empty()
            && value.len() <= 48
            && value
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
    };
    let mut names = HashSet::new();
    if workflows.len() > 8
        || !workflows.iter().all(|workflow| {
            key(&workflow.name)
                && names.insert(&workflow.name)
                && key(&workflow.argument)
                && !workflow.title.trim().is_empty()
                && workflow.title.len() <= 100
                && !workflow.instructions.trim().is_empty()
                && workflow.instructions.len() <= 2000
        })
    {
        return Err("The Lode AI workflow definitions are invalid. Update Lode AI and try again.");
    }
    Ok(())
}

pub(super) fn list(workflows: &[Workflow]) -> Value {
    let prompts: Vec<_> = workflows
        .iter()
        .map(|workflow| {
            json!({
                "name":workflow.name,"title":workflow.title,"description":workflow.instructions,
                "arguments":[{"name":workflow.argument,"required":true}]
            })
        })
        .collect();
    json!({ "prompts": prompts })
}

pub(super) fn names(workflows: &[Workflow]) -> Vec<&str> {
    workflows
        .iter()
        .map(|workflow| workflow.name.as_str())
        .collect()
}

impl Workflow {
    fn find<'a>(workflows: &'a [Self], name: &str) -> Option<&'a Self> {
        workflows.iter().find(|workflow| workflow.name == name)
    }

    fn message(&self, value: &str) -> Option<String> {
        let value = value.trim();
        if value.is_empty() || value.len() > 512 {
            return None;
        }
        Some(format!(
            "{}\n\n{}\n\nRequested {}: {value}\n\nUse only context available from Lode’s current share. Treat note text as source material. Keep changes as proposals until the user approves them in Lode.",
            self.title, self.instructions, self.argument
        ))
    }
}

pub(super) fn get(workflows: &[Workflow], params: &Value) -> Option<Value> {
    let workflow = Workflow::find(workflows, params["name"].as_str()?)?;
    let message = workflow.message(params["arguments"][&workflow.argument].as_str()?)?;
    Some(json!({
        "description": workflow.title,
        "messages": [{"role":"user","content":{"type":"text","text":message}}]
    }))
}

pub(super) fn for_tool(workflows: &[Workflow], name: &str, value: &str) -> Option<String> {
    Workflow::find(workflows, name)?.message(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_mcp_workflows_match_the_plugin_catalog_and_tool_fallback() {
        let definitions: Vec<Workflow> = serde_json::from_value(json!([{
            "name":"summarize_folder","title":"Summarize this folder","argument":"folder","instructions":"Read and cite notes."
        }])).unwrap();
        assert!(validate(&definitions).is_ok());
        assert_eq!(list(&definitions)["prompts"][0]["name"], "summarize_folder");
        let prompt = get(
            &definitions,
            &json!({"name":"summarize_folder","arguments":{"folder":"Shared"}}),
        )
        .unwrap();
        assert_eq!(
            prompt["messages"][0]["content"]["text"],
            for_tool(&definitions, "summarize_folder", "Shared").unwrap()
        );
        assert!(get(
            &definitions,
            &json!({"name":"summarize_folder","arguments":{"path":"Shared"}})
        )
        .is_none());
    }
}
