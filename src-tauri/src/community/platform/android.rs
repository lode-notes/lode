use super::*;

pub(in super::super) fn read_secret(app: &AppHandle, name: &str) -> Result<Option<String>> {
    #[derive(Deserialize)]
    struct Reply {
        value: Option<zeroize::Zeroizing<String>>,
    }
    let reply: Reply =
        crate::lode_sync::plugin_secret(app, "readPluginSecret", json!({ "name": name }))?;
    reply
        .value
        .map(|text| {
            let bytes = zeroize::Zeroizing::new(STANDARD.decode(text.as_bytes()).map_err(error)?);
            super::secrets::decode(&bytes)
        })
        .transpose()
}

pub(in super::super) fn write_secret(
    app: &AppHandle,
    name: &str,
    value: Option<&str>,
) -> Result<()> {
    let encoded = value.map(|secret| zeroize::Zeroizing::new(STANDARD.encode(secret)));
    #[derive(Serialize)]
    struct Write<'a> {
        name: &'a str,
        value: Option<&'a str>,
    }
    crate::lode_sync::plugin_secret(
        app,
        "writePluginSecret",
        Write {
            name,
            value: encoded.as_deref().map(String::as_str),
        },
    )
}
