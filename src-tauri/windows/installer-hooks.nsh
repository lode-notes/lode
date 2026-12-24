; The Unicode installer can display every language regardless of the system code page.
!define MUI_LANGDLL_ALLLANGUAGES

; NSIS ships no Bengali language files. Load ours while keeping Tauri's template.
!macroundef MUI_LANGUAGE
!macro MUI_LANGUAGE Language
  !if "${Language}" == "Bengali"
    !insertmacro MUI_LANGUAGEEX "${TAURIDIR}\windows\languages" "${Language}"
  !else
    !insertmacro MUI_LANGUAGEEX "${NSISDIR}\Contrib\Language files" "${Language}"
  !endif
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  FileOpen $0 "$INSTDIR\installer-language" w
  ${If} $0 != ""
    FileWrite $0 "$LANGUAGE"
    FileClose $0
  ${EndIf}
  Pop $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\installer-language"
  RMDir "$INSTDIR"
!macroend
