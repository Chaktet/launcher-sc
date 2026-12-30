; Al desinstalar, quita «Abrir al encender el PC» (1.17.4, index.js) para que Windows no intente
; abrir un launcher que ya no existe. Las actualizaciones también pasan por aquí (desinstalan la
; versión vieja): ahí NO se borra, o cada actualización apagaría la opción del jugador.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "SC Launcher"
  ${endIf}
!macroend

; A retained Start menu link may still launch a different copy. Always
; restart the installed binary, even when a shortcut cannot be written.
!macro scRefreshLink link
  ${if} ${FileExists} "${link}"
    CreateShortCut "${link}" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ${ifNot} ${Errors}
      WinShell::SetLnkAUMI "${link}" "${APP_ID}"
    ${endIf}
    ClearErrors
  ${endIf}
!macroend

!macro customInstall
  StrCpy $launchLink "$appExe"
  ${if} $keepShortcuts == "true"
    ; Only repair existing official shortcuts. Respect removed shortcuts.
    !insertmacro scRefreshLink "$newStartMenuLink"
    ${ifNot} ${isNoDesktopShortcut}
      !insertmacro scRefreshLink "$newDesktopLink"
    ${endIf}
  ${endIf}
!macroend
