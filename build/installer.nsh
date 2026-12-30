; Al desinstalar, quita «Abrir al encender el PC» (1.17.4, index.js) para que Windows no intente
; abrir un launcher que ya no existe. Las actualizaciones también pasan por aquí (desinstalan la
; versión vieja): ahí NO se borra, o cada actualización apagaría la opción del jugador.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "SC Launcher"
  ${endIf}
!macroend

; Update the target of an existing launcher shortcut in place. A user may
; have added arguments or replaced a similarly named shortcut themselves.
!macro scRefreshLink link
  ${if} ${FileExists} "${link}"
    System::Store "s"
    !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLink} r0 ""
    ${if} $0 P<> 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPersistFile}",.r1)'
      ${if} $1 P<> 0
        ${IPersistFile::Load} $1 '("${link}",0).r2'
        ${if} $2 = 0
          ; Read the raw path without resolving the target or searching for it.
          ${IShellLink::GetPath} $0 '(.r3,${NSIS_MAX_STRLEN},0,4).r2'
          ${if} $2 = 0
          ${andIf} $3 != "$appExe"
            ${GetFileName} "$3" $4
            ${if} $4 == "${APP_EXECUTABLE_FILENAME}"
              ${IShellLink::SetPath} $0 '("$appExe").r2'
              ${if} $2 = 0
                ${IShellLink::SetWorkingDirectory} $0 '("$INSTDIR")'
                ${IShellLink::GetIconLocation} $0 '(.r4,${NSIS_MAX_STRLEN},.r5)'
                ${if} $4 == $3
                  ${IShellLink::SetIconLocation} $0 '("$appExe",$5)'
                ${endIf}
                ${IPersistFile::Save} $1 '("${link}",1)'
              ${endIf}
            ${endIf}
          ${endIf}
        ${endIf}
        ${IUnknown::Release} $1 ""
      ${endIf}
      ${IUnknown::Release} $0 ""
    ${endIf}
    System::Store "l"
    ClearErrors
  ${endIf}
!macroend

; Never restart a retained copy via the Start menu, even if link repair failed.
!macro customInstall
  StrCpy $launchLink "$appExe"
  !include "Win\COM.nsh"
  !include "FileFunc.nsh"
  ${if} $keepShortcuts == "true"
    !insertmacro scRefreshLink "$newStartMenuLink"
    ${ifNot} ${isNoDesktopShortcut}
      !insertmacro scRefreshLink "$newDesktopLink"
    ${endIf}
  ${endIf}
!macroend
