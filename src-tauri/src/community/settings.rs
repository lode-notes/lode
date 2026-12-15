use super::*;
use std::collections::BTreeMap;

const MAX_SETTINGS_FILE: usize = 32 * 1024;

pub(crate) type Values = BTreeMap<String, Value>;

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(untagged)]
pub(crate) enum Value {
    Text(String),
    Toggle(bool),
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Text,
    Toggle,
    Select,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Field {
    id: String,
    label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(rename = "type")]
    kind: Kind,
    default: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    options: Option<Vec<String>>,
}

impl Field {
    fn accepts(&self, value: &Value) -> bool {
        match (&self.kind, value) {
            (Kind::Text, Value::Text(value)) => {
                value.encode_utf16().count() <= 256 && !value.chars().any(char::is_control)
            }
            (Kind::Toggle, Value::Toggle(_)) => true,
            (Kind::Select, Value::Text(value)) => self
                .options
                .as_ref()
                .is_some_and(|options| options.contains(value)),
            _ => false,
        }
    }
}

pub(super) fn validate(fields: &[Field]) -> Result<()> {
    let mut ids = HashSet::new();
    if fields.len() > 16
        || !fields.iter().all(|field| {
            slug(&field.id, 48)
                && ids.insert(&field.id)
                && text(&field.label, 80)
                && field
                    .description
                    .as_ref()
                    .is_none_or(|value| text(value, 240))
                && field.accepts(&field.default)
                && match (&field.kind, &field.options) {
                    (Kind::Select, Some(options)) => {
                        options.len() <= 16
                            && options.iter().all(|value| text(value, 80))
                            && options.iter().collect::<HashSet<_>>().len() == options.len()
                    }
                    (Kind::Text | Kind::Toggle, None) => true,
                    _ => false,
                }
        })
    {
        return Err("Invalid plugin settings schema (IDs, types, defaults, or options).".into());
    }
    Ok(())
}

pub(super) fn resolve(fields: &[Field], overrides: &Values) -> Values {
    fields
        .iter()
        .map(|field| {
            let value = overrides
                .get(&field.id)
                .filter(|value| field.accepts(value))
                .unwrap_or(&field.default);
            (field.id.clone(), value.clone())
        })
        .collect()
}

pub(super) fn load(folder: &Path, fields: &[Field]) -> Values {
    if fields.is_empty() {
        return Values::new();
    }
    let overrides = File::open(folder.join("settings.json"))
        .ok()
        .and_then(|file| read_limited(file, MAX_SETTINGS_FILE).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    resolve(fields, &overrides)
}

fn save(folder: &Path, fields: &[Field], mut values: Values, patch: bool) -> Result<Values> {
    if patch {
        let mut merged = load(folder, fields);
        merged.append(&mut values);
        values = merged;
    }
    let mut overrides = Values::new();
    for field in fields {
        if let Some(value) = values.remove(&field.id) {
            if !field.accepts(&value) {
                return Err(format!("Invalid value for {}.", field.label));
            }
            if value != field.default {
                overrides.insert(field.id.clone(), value);
            }
        }
    }
    if !values.is_empty() {
        return Err("Unrecognized plugin setting.".into());
    }
    let path = folder.join("settings.json");
    if overrides.is_empty() {
        remove_if_present(&path)?;
    } else {
        atomic_write(&path, &serde_json::to_vec(&overrides).map_err(error)?)?;
    }
    Ok(resolve(fields, &overrides))
}

#[tauri::command]
pub fn community_save_plugin_settings(
    app: AppHandle,
    state: State<'_, Community>,
    id: String,
    sha256: String,
    values: Values,
    patch: Option<bool>,
) -> Result<Values> {
    let _guard = state.store.lock().map_err(error)?;
    let folder = plugin_folder(&root(&app)?, &id)?;
    let release = selection(&folder)?
        .ok_or("Plugin is not installed.")?
        .active;
    if release.sha256 != sha256 {
        return Err("This plugin changed. Reopen its settings and try again.".into());
    }
    let bundle = load_bundle(&folder, &release)?;
    if bundle.manifest.id != id || bundle.manifest.settings.is_empty() {
        return Err("No settings are defined for this plugin.".into());
    }
    let patch = patch.unwrap_or_default();
    if patch
        && (bundle.manifest.api_version < 13
            || !bundle
                .manifest
                .permissions
                .contains(&Permission::TrustedApp))
    {
        return Err("Patching settings requires a trusted API v13 plugin.".into());
    }
    save(&folder, &bundle.manifest.settings, values, patch)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_validate_and_persist_and_fall_back_when_a_choice_changes() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path();
        let mut schema = json!([
            { "id": "name", "label": "Name", "type": "text", "default": "" },
            { "id": "enabled", "label": "Enabled", "type": "toggle", "default": true },
            { "id": "style", "label": "Style", "type": "select", "default": "A", "options": ["A", "B"] }
        ]);
        let fields: Vec<Field> = serde_json::from_value(schema.clone()).unwrap();
        assert!(validate(&fields).is_ok());
        let values = |data| serde_json::from_value::<Values>(data).unwrap();
        let output = |data: Values| serde_json::to_value(data).unwrap();
        assert_eq!(
            output(load(folder, &fields)),
            json!({ "name": "", "enabled": true, "style": "A" })
        );
        save(
            folder,
            &fields,
            values(json!({ "enabled": false, "style": "B" })),
            false,
        )
        .unwrap();
        assert!(save(folder, &fields, values(json!({ "style": "C" })), true).is_err());
        assert_eq!(
            output(save(folder, &fields, values(json!({ "name": "Review" })), true).unwrap()),
            json!({ "name": "Review", "enabled": false, "style": "B" })
        );

        schema[2]["options"] = json!(["A", "C"]);
        let changed: Vec<Field> = serde_json::from_value(schema.clone()).unwrap();
        assert!(validate(&changed).is_ok());
        assert_eq!(
            output(load(folder, &changed)),
            json!({ "name": "Review", "enabled": false, "style": "A" })
        );
        save(folder, &changed, Values::new(), false).unwrap();
        assert!(!folder.join("settings.json").exists());

        schema[2]["default"] = json!(false);
        assert!(validate(&serde_json::from_value::<Vec<Field>>(schema).unwrap()).is_err());
    }
}
