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

; Reuse the ProgID from older Lode installers so previous Open with selections still work.
!define LODE_MARKDOWN_CLASS "Markdown document"

!macro LODE_REMOVE_OPEN_WITH EXT
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${LODE_MARKDOWN_CLASS}"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}\OpenWithProgids"
  ; Restore a default only if an older Lode installer set it and it still points to Lode.
  ReadRegStr $0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $0 == "${LODE_MARKDOWN_CLASS}"
    ReadRegStr $0 SHCTX "Software\Classes\.${EXT}" "${LODE_MARKDOWN_CLASS}_backup"
    ${If} $0 == ""
    ${OrIf} $0 == "${LODE_MARKDOWN_CLASS}"
      DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
    ${Else}
      WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$0"
    ${EndIf}
  ${EndIf}
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${LODE_MARKDOWN_CLASS}_backup"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\${LODE_MARKDOWN_CLASS}" "" "Lode Markdown document"
  WriteRegStr SHCTX "Software\Classes\${LODE_MARKDOWN_CLASS}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr SHCTX "Software\Classes\${LODE_MARKDOWN_CLASS}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr SHCTX "Software\Classes\.md\OpenWithProgids" "${LODE_MARKDOWN_CLASS}" ""
  WriteRegStr SHCTX "Software\Classes\.markdown\OpenWithProgids" "${LODE_MARKDOWN_CLASS}" ""
  !insertmacro UPDATEFILEASSOC

  Push $0
  FileOpen $0 "$INSTDIR\installer-language" w
  ${If} $0 != ""
    FileWrite $0 "$LANGUAGE"
    FileClose $0
  ${EndIf}
  Pop $0
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Push $0
  ReadRegStr $0 SHCTX "Software\Classes\${LODE_MARKDOWN_CLASS}\shell\open\command" ""
  ${If} $0 == "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
    !insertmacro LODE_REMOVE_OPEN_WITH "md"
    !insertmacro LODE_REMOVE_OPEN_WITH "markdown"
    DeleteRegKey SHCTX "Software\Classes\${LODE_MARKDOWN_CLASS}"
    !insertmacro UPDATEFILEASSOC
  ${EndIf}
  Pop $0

  Delete "$INSTDIR\installer-language"
  RMDir "$INSTDIR"
!macroend
