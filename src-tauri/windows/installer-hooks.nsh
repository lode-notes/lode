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
