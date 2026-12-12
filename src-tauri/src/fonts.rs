#[tauri::command]
pub async fn system_font_families() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(installed_families)
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(windows)]
fn installed_families() -> Result<Vec<String>, String> {
    windows_families().map_err(|error| error.to_string())
}

#[cfg(windows)]
fn windows_families() -> windows::core::Result<Vec<String>> {
    use std::collections::BTreeSet;
    use windows::Win32::Graphics::DirectWrite::{
        DWriteCreateFactory, IDWriteFactory, DWRITE_FACTORY_TYPE_SHARED,
    };

    // DirectWrite owns the collection and bounds-checks each index and buffer.
    unsafe {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
        let mut collection = None;
        factory.GetSystemFontCollection(&mut collection, true)?;
        let Some(collection) = collection else {
            return Ok(Vec::new());
        };

        let mut families = BTreeSet::new();
        for index in 0..collection.GetFontFamilyCount() {
            let names = collection.GetFontFamily(index)?.GetFamilyNames()?;
            for index in 0..names.GetCount() {
                let mut name = vec![0; names.GetStringLength(index)? as usize + 1];
                names.GetString(index, &mut name)?;
                name.pop();
                let name = String::from_utf16_lossy(&name);
                if !name.trim().is_empty() {
                    families.insert(name);
                }
            }
        }
        Ok(families.into_iter().collect())
    }
}

#[cfg(not(windows))]
fn installed_families() -> Result<Vec<String>, String> {
    Ok(Vec::new())
}
