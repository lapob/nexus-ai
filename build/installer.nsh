; Interfaccia dell'installer NexusNXS: una schermata per scegliere, una per l'avanzamento, una per aprire l'app.
; Solo grafica, testi e controlli sulla cartella: nessun download, nessun motore o componente facoltativo.
; Le immagini vengono da scripts/generate-installer-art.mjs; copia, registro e aggiornamenti restano di electron-builder.

!include LogicLib.nsh
!include nsDialogs.nsh
!include WinMessages.nsh
!include FileFunc.nsh
!include WordFunc.nsh
!include MUI2.nsh

!define NXS_ART "${__FILEDIR__}\installer"
!define NXS_BG 05080D
!define NXS_FIELD 0D141B
!define NXS_TEXT EAF6F8
!define NXS_MUTED 9FB4BC
!define NXS_ERROR FFA899
!define NXS_STATIC 0x54000000 ; WS_CHILD|WS_VISIBLE|WS_CLIPSIBLINGS
!define NXS_BITMAP 0x5400000E ; + SS_BITMAP
!define NXS_PATH 0x5400008C ; + SS_NOPREFIX|SS_LEFTNOWORDWRAP
!define NXS_BUTTON 0x54018080 ; + WS_TABSTOP|BS_BITMAP|BS_FLAT

ManifestDPIAware true

!ifdef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.nxsWindow
  !define NXS_UN "un."
!else
  !define MUI_CUSTOMFUNCTION_GUIINIT nxsWindow
  !define NXS_UN ""
  Var nxsHome
  Var nxsInstalled
  Var nxsDesktop
  Var nxsOpen
  Var nxsPath
  Var nxsSpace
  Var nxsError
!endif
Var nxsScale
Var nxsLang
Var nxsPage
Var nxsKeyboard
Var nxsFontTitle
Var nxsFontText
Var nxsFontSmall
Var nxsTitle
Var nxsNote
Var nxsTemp
Var nxsButton1
Var nxsImage1
Var nxsState1
Var nxsButton2
Var nxsImage2
Var nxsState2
!ifndef BUILD_UNINSTALLER
  Var nxsButton3
  Var nxsImage3
  Var nxsState3
  Var nxsButton4
  Var nxsImage4
  Var nxsState4
!endif

; ---- Mattoni ------------------------------------------------------------------------------------------------------

; Misura del disegno → punti veri, con lo stesso arrotondamento delle immagini.
!macro NXS_PX OUT VALUE
  IntOp ${OUT} ${VALUE} * $nxsScale
  IntOp ${OUT} ${OUT} + 50
  IntOp ${OUT} ${OUT} / 100
!macroend

!macro NXS_FONT OUT SIZE WEIGHT
  !insertmacro NXS_PX $0 ${SIZE}
  IntOp $0 0 - $0
  System::Call 'gdi32::CreateFontW(i r0, i 0, i 0, i 0, i ${WEIGHT}, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Geist") p .s'
  Pop ${OUT}
!macroend

!macro NXS_CONTROL OUT CLASS STYLE X Y W H TEXT
  !insertmacro NXS_PX $R1 ${X}
  !insertmacro NXS_PX $R2 ${Y}
  !insertmacro NXS_PX $R3 ${W}
  !insertmacro NXS_PX $R4 ${H}
  StrCpy $R5 `${TEXT}`
  System::Call 'user32::CreateWindowExW(i 0, w "${CLASS}", w R5, i ${STYLE}, i R1, i R2, i R3, i R4, p $nxsPage, p 0, p 0, p 0) p .s'
  Pop ${OUT}
!macroend

!macro NXS_LABEL OUT FONT COLOR BG STYLE X Y W H TEXT
  !insertmacro NXS_CONTROL ${OUT} "STATIC" ${STYLE} ${X} ${Y} ${W} ${H} `${TEXT}`
  SendMessage ${OUT} ${WM_SETFONT} ${FONT} 0
  SetCtlColors ${OUT} ${COLOR} ${BG}
!macroend

!macro NXS_PICTURE X Y W H NAME
  !insertmacro NXS_CONTROL $nxsTemp "STATIC" ${NXS_BITMAP} ${X} ${Y} ${W} ${H} ""
  System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\ui\${NAME}.bmp", i 0, i 0, i 0, i 0x10) p .r0'
  System::Call 'user32::SendMessageW(p $nxsTemp, i 0x172, p 0, p r0)' ; STM_SETIMAGE
  SetCtlColors $nxsTemp ${NXS_TEXT} ${NXS_BG} ; niente lampi chiari mentre si disegna
!macroend

; Il nucleo gira da solo (controllo di Windows); se le animazioni sono spente resta l'immagine del pannello.
!macro NXS_ARTWORK
  !ifndef BUILD_UNINSTALLER
    System::Call 'user32::SystemParametersInfoW(i 0x1042, i 0, *i .r0, i 0)'
    ${If} $0 <> 0
      !insertmacro NXS_CONTROL $nxsTemp "SysAnimate32" 0x54000004 20 76 224 224 ""
      SendMessage $nxsTemp 0x467 0 "STR:$PLUGINSDIR\ui\core.avi" $0 ; ACM_OPENW
      ${If} $0 = 0
        ShowWindow $nxsTemp ${SW_HIDE}
      ${EndIf}
    ${EndIf}
  !endif
  !insertmacro NXS_PICTURE 0 0 264 440 "panel-$nxsLang"
!macroend

; Pulsante vero di Windows (tastiera, lettori dello schermo) con il disegno di NexusNXS; il bordo di sistema è ritagliato.
!macro NXS_PUSH N NAME X Y W H TEXT CALLBACK
  !define /redef /math NXS_X ${X} - 4
  !define /redef /math NXS_Y ${Y} - 4
  !define /redef /math NXS_W ${W} + 8
  !define /redef /math NXS_H ${H} + 8
  StrCpy $nxsImage${N} `${NAME}`
  StrCpy $nxsState${N} ""
  !insertmacro NXS_PX $R1 ${NXS_X}
  !insertmacro NXS_PX $R2 ${NXS_Y}
  !insertmacro NXS_PX $R3 ${NXS_W}
  !insertmacro NXS_PX $R4 ${NXS_H}
  IntOp $R1 $R1 - 8
  IntOp $R2 $R2 - 8
  IntOp $R5 $R3 + 16
  IntOp $R6 $R4 + 16
  nsDialogs::CreateControl /NOUNLOAD "BUTTON" ${NXS_BUTTON} 0 $R1 $R2 $R5 $R6 `${TEXT}`
  Pop $nxsButton${N}
  SetCtlColors $nxsButton${N} ${NXS_TEXT} ${NXS_BG}
  System::Call 'uxtheme::SetWindowTheme(p $nxsButton${N}, w " ", w " ")'
  IntOp $R3 $R3 + 8
  IntOp $R4 $R4 + 8
  System::Call 'gdi32::CreateRectRgn(i 8, i 8, i R3, i R4) p .r0'
  System::Call 'user32::SetWindowRgn(p $nxsButton${N}, p r0, i 1)'
  !insertmacro NXS_PAINT ${N} "rest"
  GetFunctionAddress $0 ${CALLBACK}
  nsDialogs::OnClick $nxsButton${N} $0
!macroend

!macro NXS_PAINT N STATE
  ${If} $nxsState${N} != "$nxsImage${N}-${STATE}"
    StrCpy $nxsState${N} "$nxsImage${N}-${STATE}"
    System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\ui\$nxsState${N}.bmp", i 0, i 0, i 0, i 0x10) p .r0'
    System::Call 'user32::SendMessageW(p $nxsButton${N}, i 0xF7, p 0, p r0) p .r0' ; BM_SETIMAGE
    ${If} $0 <> 0
      System::Call 'gdi32::DeleteObject(p r0)'
    ${EndIf}
  ${EndIf}
!macroend

!macro NXS_REFRESH N
  ${If} $nxsButton${N} != ""
    ${If} $nxsKeyboard = 1
    ${AndIf} $4 = $nxsButton${N}
      !insertmacro NXS_PAINT ${N} "focus"
    ${ElseIf} $3 = $nxsButton${N}
      !insertmacro NXS_PAINT ${N} "hover"
    ${Else}
      !insertmacro NXS_PAINT ${N} "rest"
    ${EndIf}
  ${EndIf}
!macroend

!macro NXS_OPEN_PAGE
  StrCpy $nxsButton1 ""
  StrCpy $nxsButton2 ""
  !ifndef BUILD_UNINSTALLER
    StrCpy $nxsButton3 ""
    StrCpy $nxsButton4 ""
  !endif
  nsDialogs::Create /NOUNLOAD 1018
  Pop $nxsPage
  SetCtlColors $nxsPage ${NXS_TEXT} ${NXS_BG}
!macroend

!macro NXS_SHOW_PAGE
  System::Call 'user32::PostMessageW(p $nxsPage, i 0x28, p $nxsButton1, p 1)' ; WM_NEXTDLGCTL
  GetFunctionAddress $0 ${NXS_UN}nxsTick
  nsDialogs::CreateTimer /NOUNLOAD $0 40
  nsDialogs::Show
!macroend

!macro NXS_FUNCTIONS UN EVENT
  ; Finestra scura su misura: niente intestazione, niente riga del marchio, pulsanti nostri dentro le pagine.
  Function ${UN}nxsWindow
    InitPluginsDir
    StrCpy $nxsLang "en"
    ${If} $LANGUAGE == 1040
      StrCpy $nxsLang "it"
    ${EndIf}
    System::Call 'user32::GetDC(p 0) p .r1'
    System::Call 'gdi32::GetDeviceCaps(p r1, i 88) i .r0' ; LOGPIXELSX
    System::Call 'user32::ReleaseDC(p 0, p r1)'
    IntOp $nxsScale $0 * 100
    IntOp $nxsScale $nxsScale / 96
    !ifdef NXS_PREVIEW
      ${GetParameters} $R0
      ${GetOptions} $R0 "/NXSSCALE=" $R1
      ${IfNot} ${Errors}
        StrCpy $nxsScale $R1
      ${EndIf}
      ${GetOptions} $R0 "/NXSKEYS" $R1
      ${IfNot} ${Errors}
        StrCpy $nxsKeyboard 1
      ${EndIf}
    !endif
    ; La scala scende finché la finestra sta nello schermo, barra delle applicazioni esclusa.
    System::Call '*(i, i, i, i) p .r1'
    System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, p r1, i 0)'
    System::Call '*$1(i .r2, i .r3, i .r4, i .r5)'
    System::Free $1
    IntOp $4 $4 - $2
    IntOp $5 $5 - $3
    IntOp $6 $4 * 100
    IntOp $6 $6 / 700
    ${If} $nxsScale > $6
      StrCpy $nxsScale $6
    ${EndIf}
    IntOp $6 $5 * 100
    IntOp $6 $6 / 490
    ${If} $nxsScale > $6
      StrCpy $nxsScale $6
    ${EndIf}
    ${If} $nxsScale >= 200
      StrCpy $nxsScale 200
    ${ElseIf} $nxsScale >= 175
      StrCpy $nxsScale 175
    ${ElseIf} $nxsScale >= 150
      StrCpy $nxsScale 150
    ${ElseIf} $nxsScale >= 125
      StrCpy $nxsScale 125
    ${Else}
      StrCpy $nxsScale 100
    ${EndIf}

    Push $OUTDIR
    SetOutPath "$PLUGINSDIR\ui"
    ${Select} $nxsScale
      ${Case} 200
        !insertmacro NXS_FILES 200
      ${Case} 175
        !insertmacro NXS_FILES 175
      ${Case} 150
        !insertmacro NXS_FILES 150
      ${Case} 125
        !insertmacro NXS_FILES 125
      ${Default}
        !insertmacro NXS_FILES 100
    ${EndSelect}
    File "${NXS_ART}\geist.ttf"
    Pop $0
    ${If} $0 != ""
      SetOutPath $0
    ${Else}
      SetOutPath $TEMP
    ${EndIf}
    System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\ui\geist.ttf", i 0x10, p 0)'
    !insertmacro NXS_FONT $nxsFontTitle 27 600
    !insertmacro NXS_FONT $nxsFontText 14 400
    !insertmacro NXS_FONT $nxsFontSmall 13 400
    System::Call '*(i 8, i 0x80) p .r1'
    System::Call 'comctl32::InitCommonControlsEx(p r1)'
    System::Free $1

    ; Barra del titolo scura e, su Windows 11, dello stesso colore del fondo.
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x0D0805, i 4)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 36, *i 0xBCB49F, i 4)'
    SetCtlColors $HWNDPARENT ${NXS_TEXT} ${NXS_BG}
    !insertmacro NXS_HIDE 1
    !insertmacro NXS_HIDE 2
    !insertmacro NXS_HIDE 3
    !insertmacro NXS_HIDE 1028
    !insertmacro NXS_HIDE 1034
    !insertmacro NXS_HIDE 1035
    !insertmacro NXS_HIDE 1036
    !insertmacro NXS_HIDE 1037
    !insertmacro NXS_HIDE 1038
    !insertmacro NXS_HIDE 1039
    !insertmacro NXS_HIDE 1045
    !insertmacro NXS_HIDE 1046
    !insertmacro NXS_HIDE 1256

    ; Area utile 680×440, al centro dello schermo; bordo e titolo li misura Windows.
    System::Call '*(i, i, i, i) p .r1'
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, p r1)'
    System::Call '*$1(i .r2, i .r3, i .r4, i .r5)'
    System::Call 'user32::GetClientRect(p $HWNDPARENT, p r1)'
    System::Call '*$1(i, i, i .r6, i .r7)'
    IntOp $4 $4 - $2
    IntOp $4 $4 - $6
    IntOp $5 $5 - $3
    IntOp $5 $5 - $7
    !insertmacro NXS_PX $R3 680
    !insertmacro NXS_PX $R4 440
    IntOp $4 $4 + $R3
    IntOp $5 $5 + $R4
    System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, p r1, i 0)'
    System::Call '*$1(i .r2, i .r3, i .r6, i .r7)'
    System::Free $1
    IntOp $2 $2 + $6
    IntOp $2 $2 - $4
    IntOp $2 $2 / 2
    IntOp $3 $3 + $7
    IntOp $3 $3 - $5
    IntOp $3 $3 / 2
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r2, i r3, i r4, i r5, i 0x14)'
    GetDlgItem $0 $HWNDPARENT 1018
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i R3, i R4, i 0x14)'
  FunctionEnd

  Function ${EVENT}onGUIEnd
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\ui\geist.ttf", i 0x10, p 0)'
  FunctionEnd

  Function ${UN}nxsTick
    Push $0
    Push $1
    Push $2
    Push $3
    Push $4
    System::Call '*(i, i) p .r0'
    System::Call 'user32::GetCursorPos(p r0)'
    System::Call '*$0(i .r1, i .r2)'
    System::Free $0
    System::Call 'user32::WindowFromPoint(i r1, i r2) p .r3'
    System::Call 'user32::GetFocus() p .r4'
    System::Call 'user32::GetAsyncKeyState(i 9) i .r1'
    IntOp $1 $1 & 0x8000
    ${If} $1 <> 0
      StrCpy $nxsKeyboard 1
    ${EndIf}
    System::Call 'user32::GetAsyncKeyState(i 1) i .r1'
    IntOp $1 $1 & 0x8000
    ${If} $1 <> 0
      StrCpy $nxsKeyboard 0
    ${EndIf}
    !insertmacro NXS_REFRESH 1
    !insertmacro NXS_REFRESH 2
    !ifndef BUILD_UNINSTALLER
      !insertmacro NXS_REFRESH 3
      !insertmacro NXS_REFRESH 4
    !endif
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
  FunctionEnd

  Function ${UN}nxsStopTick
    GetFunctionAddress $0 ${UN}nxsTick
    nsDialogs::KillTimer /NOUNLOAD $0
  FunctionEnd

  Function ${UN}nxsNext
    Pop $0
    System::Call 'user32::PostMessageW(p $HWNDPARENT, i 0x111, p 1, p 0)'
  FunctionEnd

  Function ${UN}nxsCancel
    Pop $0
    System::Call 'user32::PostMessageW(p $HWNDPARENT, i 0x111, p 2, p 0)'
  FunctionEnd

  Function ${UN}nxsProgress
    StrCpy $nxsPage $mui.InstFilesPage
    !insertmacro NXS_PX $R3 680
    !insertmacro NXS_PX $R4 440
    System::Call 'user32::SetWindowPos(p $nxsPage, p 0, i 0, i 0, i R3, i R4, i 0x14)'
    SetCtlColors $nxsPage ${NXS_TEXT} ${NXS_BG}
    ShowWindow $mui.InstFilesPage.Text ${SW_HIDE}
    ShowWindow $mui.InstFilesPage.ShowLogButton ${SW_HIDE}
    ShowWindow $mui.InstFilesPage.Log ${SW_HIDE}
    !insertmacro NXS_LABEL $nxsTitle $nxsFontTitle ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 164 340 38 "$(nxsWorking)"
    !insertmacro NXS_LABEL $nxsNote $nxsFontText ${NXS_MUTED} ${NXS_BG} ${NXS_STATIC} 300 206 340 44 "$(nxsWorkingNote)"
    !insertmacro NXS_ARTWORK
    System::Call 'uxtheme::SetWindowTheme(p $mui.InstFilesPage.ProgressBar, w " ", w " ")'
    System::Call 'user32::SetWindowLongW(p $mui.InstFilesPage.ProgressBar, i -20, i 0)' ; via il bordo incassato
    SendMessage $mui.InstFilesPage.ProgressBar 0x409 0 0xEAE55E ; PBM_SETBARCOLOR
    SendMessage $mui.InstFilesPage.ProgressBar 0x2001 0 0x2C2018 ; PBM_SETBKCOLOR
    !insertmacro NXS_PX $R1 300
    !insertmacro NXS_PX $R2 262
    !insertmacro NXS_PX $R3 340
    !insertmacro NXS_PX $R4 6
    System::Call 'user32::SetWindowPos(p $mui.InstFilesPage.ProgressBar, p 0, i R1, i R2, i R3, i R4, i 0x24)'
    System::Call 'gdi32::CreateRoundRectRgn(i 0, i 0, i R3, i R4, i R4, i R4) p .r0'
    System::Call 'user32::SetWindowRgn(p $mui.InstFilesPage.ProgressBar, p r0, i 1)'
  FunctionEnd

  ; Se qualcosa si ferma, lo dice e lascia un modo chiaro per uscire.
  Function ${UN}nxsFailed
    SendMessage $nxsTitle ${WM_SETTEXT} 0 "STR:$(nxsFailedTitle)"
    SendMessage $nxsNote ${WM_SETTEXT} 0 "STR:$(nxsFailedNote)"
    ShowWindow $mui.InstFilesPage.ProgressBar ${SW_HIDE}
  FunctionEnd
!macroend

!macro NXS_HIDE ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ${If} $0 <> 0
    System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i 0, i 0, i 0x94)' ; fuori vista ma ancora attivo per Invio ed Esc
  ${EndIf}
!macroend

!ifdef BUILD_UNINSTALLER
  ; Nella rimozione il nucleo resta fermo: il programma che resta sul PC pesa meno.
  !macro NXS_FILES SCALE
    File "${NXS_ART}\${SCALE}\panel-*.bmp"
    File "${NXS_ART}\${SCALE}\remove-*.bmp"
    File "${NXS_ART}\${SCALE}\cancel-*.bmp"
    File "${NXS_ART}\${SCALE}\close-*.bmp"
  !macroend
!else
  !macro NXS_FILES SCALE
    File /x "remove-*.bmp" "${NXS_ART}\${SCALE}\*.*"
  !macroend
!endif

; ---- Pagine -------------------------------------------------------------------------------------------------------

; Installazione per l'utente corrente, senza domande; una vecchia installazione per tutti si aggiorna dov'è.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $hasPerMachineInstallation == "1"
    ${AndIf} $hasPerUserInstallation == "0"
      StrCpy $isForceMachineInstall "1"
    ${Else}
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !endif
!macroend

!macro customPageAfterChangeDir
  Page custom nxsSetup nxsSetupLeave
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW nxsProgress
!macroend

!macro customFinishPage
  Page custom nxsDone nxsDoneLeave
  AutoCloseWindow true
!macroend

!macro customUnWelcomePage
  UninstPage custom un.nxsSetup un.nxsStopTick
!macroend

; Le due pagine finali di MUI per la rimozione usano la stessa finestra di tutto il resto.
!macroundef MUI_UNPAGE_INSTFILES
!macro MUI_UNPAGE_INSTFILES
  !insertmacro MUI_UNPAGE_INIT
  !insertmacro MUI_SET MUI_PAGE_CUSTOMFUNCTION_SHOW un.nxsProgress
  !insertmacro MUI_PAGEDECLARATION_INSTFILES
!macroend
!macroundef MUI_UNPAGE_FINISH
!macro MUI_UNPAGE_FINISH
  UninstPage custom un.nxsDone un.nxsStopTick
  AutoCloseWindow true
!macroend

!macro NXS_TEXTS
  LangString nxsFresh ${LANG_ITALIAN} "Installa NexusNXS"
  LangString nxsFresh ${LANG_ENGLISH} "Install NexusNXS"
  LangString nxsFreshNote ${LANG_ITALIAN} "Versione ${VERSION}, solo per il tuo account. Non servono permessi di amministratore."
  LangString nxsFreshNote ${LANG_ENGLISH} "Version ${VERSION}, for your account only. No administrator rights needed."
  LangString nxsUpdate ${LANG_ITALIAN} "Aggiorna NexusNXS"
  LangString nxsUpdate ${LANG_ENGLISH} "Update NexusNXS"
  LangString nxsUpdateNote ${LANG_ITALIAN} "Dalla versione $nxsInstalled alla ${VERSION}. Chat e impostazioni restano al loro posto."
  LangString nxsUpdateNote ${LANG_ENGLISH} "From version $nxsInstalled to ${VERSION}. Your chats and settings stay in place."
  LangString nxsAgain ${LANG_ITALIAN} "Reinstalla NexusNXS"
  LangString nxsAgain ${LANG_ENGLISH} "Reinstall NexusNXS"
  LangString nxsAgainNote ${LANG_ITALIAN} "La versione ${VERSION} è già su questo PC. Reinstallarla ripara i file; chat e impostazioni restano."
  LangString nxsAgainNote ${LANG_ENGLISH} "Version ${VERSION} is already on this PC. Reinstalling repairs its files; chats and settings stay."
  LangString nxsOlder ${LANG_ITALIAN} "Torna alla ${VERSION}"
  LangString nxsOlder ${LANG_ENGLISH} "Go back to ${VERSION}"
  LangString nxsOlderNote ${LANG_ITALIAN} "Su questo PC c’è già la $nxsInstalled, più nuova. Continua solo se vuoi davvero la precedente."
  LangString nxsOlderNote ${LANG_ENGLISH} "This PC already has $nxsInstalled, which is newer. Continue only if you really want the older one."
  LangString nxsFolder ${LANG_ITALIAN} "Cartella"
  LangString nxsFolder ${LANG_ENGLISH} "Folder"
  LangString nxsFolderPick ${LANG_ITALIAN} "Scegli dove installare NexusNXS"
  LangString nxsFolderPick ${LANG_ENGLISH} "Choose where to install NexusNXS"
  LangString nxsSpaceText ${LANG_ITALIAN} "Servono $1 MB, liberi $2 GB"
  LangString nxsSpaceText ${LANG_ENGLISH} "Needs $1 MB, $2 GB free"
  LangString nxsShortcut ${LANG_ITALIAN} "Icona sul desktop"
  LangString nxsShortcut ${LANG_ENGLISH} "Desktop shortcut"
  LangString nxsInstall ${LANG_ITALIAN} "Installa"
  LangString nxsInstall ${LANG_ENGLISH} "Install"
  LangString nxsCancelText ${LANG_ITALIAN} "Annulla"
  LangString nxsCancelText ${LANG_ENGLISH} "Cancel"
  LangString nxsChange ${LANG_ITALIAN} "Cambia cartella"
  LangString nxsChange ${LANG_ENGLISH} "Change folder"
  LangString nxsErrorBusy ${LANG_ITALIAN} "Questa cartella contiene già altri file. Scegline una vuota."
  LangString nxsErrorBusy ${LANG_ENGLISH} "This folder already contains other files. Choose an empty one."
  LangString nxsErrorWrite ${LANG_ITALIAN} "Non posso scrivere in questa cartella. Scegline un’altra."
  LangString nxsErrorWrite ${LANG_ENGLISH} "This folder can’t be written to. Choose another one."
  LangString nxsErrorSpace ${LANG_ITALIAN} "Spazio insufficiente. Libera spazio o scegli un altro disco."
  LangString nxsErrorSpace ${LANG_ENGLISH} "Not enough space. Free some up or choose another drive."
  LangString nxsReady ${LANG_ITALIAN} "Tutto pronto"
  LangString nxsReady ${LANG_ENGLISH} "All set"
  LangString nxsReadyNote ${LANG_ITALIAN} "NexusNXS ${VERSION} è installata. La trovi anche nel menu Start e si aggiorna da sola."
  LangString nxsReadyNote ${LANG_ENGLISH} "NexusNXS ${VERSION} is installed. It’s in the Start menu too and keeps itself up to date."
  LangString nxsOpenText ${LANG_ITALIAN} "Apri NexusNXS"
  LangString nxsOpenText ${LANG_ENGLISH} "Open NexusNXS"
  LangString nxsCloseText ${LANG_ITALIAN} "Chiudi"
  LangString nxsCloseText ${LANG_ENGLISH} "Close"
!macroend

!macro NXS_UNTEXTS
  LangString nxsRemove ${LANG_ITALIAN} "Disinstallare NexusNXS?"
  LangString nxsRemove ${LANG_ENGLISH} "Uninstall NexusNXS?"
  LangString nxsRemoveNote ${LANG_ITALIAN} "Tolgo l’app da questo PC. Chat e impostazioni restano nel tuo profilo: se la reinstalli, le ritrovi."
  LangString nxsRemoveNote ${LANG_ENGLISH} "This removes the app from this PC. Your chats and settings stay in your profile: reinstall to get them back."
  LangString nxsRemoveText ${LANG_ITALIAN} "Disinstalla"
  LangString nxsRemoveText ${LANG_ENGLISH} "Uninstall"
  LangString nxsCancelText ${LANG_ITALIAN} "Annulla"
  LangString nxsCancelText ${LANG_ENGLISH} "Cancel"
  LangString nxsRemoved ${LANG_ITALIAN} "Rimozione completata"
  LangString nxsRemoved ${LANG_ENGLISH} "Uninstall complete"
  LangString nxsRemovedNote ${LANG_ITALIAN} "L’app non è più su questo PC. Chat e impostazioni sono ancora nel tuo profilo Windows."
  LangString nxsRemovedNote ${LANG_ENGLISH} "The app is no longer on this PC. Your chats and settings are still in your Windows profile."
  LangString nxsCloseText ${LANG_ITALIAN} "Chiudi"
  LangString nxsCloseText ${LANG_ENGLISH} "Close"
!macroend

!macro NXS_PROGRESS_TEXTS IT IT_NOTE EN EN_NOTE
  LangString nxsWorking ${LANG_ITALIAN} "${IT}"
  LangString nxsWorking ${LANG_ENGLISH} "${EN}"
  LangString nxsWorkingNote ${LANG_ITALIAN} "${IT_NOTE}"
  LangString nxsWorkingNote ${LANG_ENGLISH} "${EN_NOTE}"
  LangString nxsFailedTitle ${LANG_ITALIAN} "Non è andata a buon fine"
  LangString nxsFailedTitle ${LANG_ENGLISH} "That didn’t work"
  LangString nxsFailedNote ${LANG_ITALIAN} "Chiudi questa finestra e NexusNXS, poi riprova. I tuoi dati non sono stati toccati."
  LangString nxsFailedNote ${LANG_ENGLISH} "Close this window and NexusNXS, then try again. Your data has not been touched."
!macroend

!macro NXS_ONLY_INSTALLER
  !insertmacro NXS_TEXTS
  !insertmacro NXS_PROGRESS_TEXTS "Installazione in corso" "Bastano pochi secondi." "Installing" "This takes a few seconds."

  Function nxsMeasure
    ; $1 MB richiesti, $2 GB liberi con un decimale, $3 MB liberi
    IntOp $1 ${APP_64_UNPACKED_SIZE} / 1024
    ${GetRoot} "$INSTDIR" $4
    System::Call 'kernel32::GetDiskFreeSpaceExW(w "$4\", *l .r3, p 0, p 0) i .r5'
    ${If} $5 = 0
      StrCpy $3 ""
      StrCpy $2 "?"
      Return
    ${EndIf}
    System::Int64Op $3 / 1048576
    Pop $3
    IntOp $2 $3 * 10
    IntOp $2 $2 / 1024
    IntOp $5 $2 % 10
    IntOp $2 $2 / 10
    ${If} $2 < 100
      ${If} $nxsLang == "it"
        StrCpy $2 "$2,$5"
      ${Else}
        StrCpy $2 "$2.$5"
      ${EndIf}
    ${EndIf}
  FunctionEnd

  Function nxsShowFolder
    Call nxsMeasure
    ; Percorso accorciato al centro sulla misura vera del testo: si vedono sempre disco e cartella finale.
    System::Call 'user32::GetDC(p $nxsPath) p .r4'
    System::Call 'gdi32::SelectObject(p r4, p $nxsFontSmall)'
    ${If} $nxsInstalled == ""
      !insertmacro NXS_PX $5 196
    ${Else}
      !insertmacro NXS_PX $5 284
    ${EndIf}
    StrCpy $6 $INSTDIR
    System::Call 'shlwapi::PathCompactPathW(p r4, w r6R6, i r5)'
    StrCpy $6 $R6
    System::Call 'user32::ReleaseDC(p $nxsPath, p r4)'
    SendMessage $nxsPath ${WM_SETTEXT} 0 "STR:$6"
    SendMessage $nxsSpace ${WM_SETTEXT} 0 "STR:$(nxsSpaceText)"
    SendMessage $nxsError ${WM_SETTEXT} 0 "STR:"
  FunctionEnd

  ; La rimozione svuota la cartella dell'app: deve quindi essere solo sua. «D:\Giochi» diventa «D:\Giochi\NexusNXS».
  Function nxsBrowse
    Pop $0
    nsDialogs::SelectFolderDialog "$(nxsFolderPick)" "$INSTDIR"
    Pop $0
    ${If} $0 == "error"
    ${OrIf} $0 == ""
      Return
    ${EndIf}
    StrCpy $1 $0 1 -1
    ${If} $1 == "\"
      StrCpy $0 $0 -1
    ${EndIf}
    ${GetFileName} "$0" $1
    ${If} $1 != "${APP_FILENAME}"
      StrCpy $0 "$0\${APP_FILENAME}"
    ${EndIf}
    StrCpy $INSTDIR $0
    Call nxsShowFolder
    Call nxsCheckFolder
  FunctionEnd

  ; $3 = 1 se la cartella contiene file che non sono dell'app. Quella predefinita e quella già registrata sono nostre.
  Function nxsOccupied
    StrCpy $3 "0"
    ${If} $INSTDIR == "$LOCALAPPDATA\Programs\${APP_FILENAME}"
    ${OrIf} $INSTDIR == $perUserInstallationFolder
    ${OrIf} $INSTDIR == $perMachineInstallationFolder
    ${OrIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      Return
    ${EndIf}
    FindFirst $1 $2 "$INSTDIR\*.*"
    ${DoWhile} $2 != ""
      ${If} $2 != "."
      ${AndIf} $2 != ".."
        StrCpy $3 "1"
        ${ExitDo}
      ${EndIf}
      FindNext $1 $2
    ${Loop}
    FindClose $1
  FunctionEnd

  ; Lascia in $0 il problema da mostrare, o niente.
  Function nxsCheckFolder
    StrCpy $0 ""
    Call nxsMeasure
    ${If} $3 != ""
    ${AndIf} $3 < $1
      StrCpy $0 "$(nxsErrorSpace)"
    ${EndIf}
    Call nxsOccupied
    ${If} $3 == "1"
      StrCpy $0 "$(nxsErrorBusy)"
    ${EndIf}
    SendMessage $nxsError ${WM_SETTEXT} 0 "STR:$0"
  FunctionEnd

  Function nxsToggle
    Pop $0
    ${If} $nxsDesktop == "0"
      StrCpy $nxsDesktop "1"
      StrCpy $nxsImage4 "on"
    ${Else}
      StrCpy $nxsDesktop "0"
      StrCpy $nxsImage4 "off"
    ${EndIf}
    Call nxsToggleName
    Call nxsTick
  FunctionEnd

  ; Il nome letto dai lettori dello schermo dice anche lo stato.
  Function nxsToggleName
    StrCpy $0 "on"
    ${If} $nxsLang == "it"
      StrCpy $0 "sì"
    ${EndIf}
    ${If} $nxsDesktop == "0"
      StrCpy $0 "off"
      ${If} $nxsLang == "it"
        StrCpy $0 "no"
      ${EndIf}
    ${EndIf}
    SendMessage $nxsButton4 ${WM_SETTEXT} 0 "STR:$(nxsShortcut): $0"
  FunctionEnd

  Function nxsSetup
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ${If} $nxsHome == ""
      StrCpy $nxsHome "1"
      StrCpy $nxsDesktop "1"
    ${EndIf}
    StrCpy $nxsInstalled ""
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ReadRegStr $nxsInstalled SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${EndIf}
    StrCpy $R7 "$(nxsFresh)"
    StrCpy $R8 "$(nxsFreshNote)"
    StrCpy $R9 "install"
    ${If} $nxsInstalled != ""
      ${VersionCompare} "${VERSION}" "$nxsInstalled" $0
      ${If} $0 = 1
        StrCpy $R7 "$(nxsUpdate)"
        StrCpy $R8 "$(nxsUpdateNote)"
        StrCpy $R9 "update"
      ${ElseIf} $0 = 2
        StrCpy $R7 "$(nxsOlder)"
        StrCpy $R8 "$(nxsOlderNote)"
      ${Else}
        StrCpy $R7 "$(nxsAgain)"
        StrCpy $R8 "$(nxsAgainNote)"
        StrCpy $R9 "reinstall"
      ${EndIf}
    ${EndIf}

    !insertmacro NXS_OPEN_PAGE
    !insertmacro NXS_LABEL $nxsTitle $nxsFontTitle ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 64 344 38 "$R7"
    !insertmacro NXS_LABEL $nxsNote $nxsFontText ${NXS_MUTED} ${NXS_BG} ${NXS_STATIC} 300 108 340 44 "$R8"
    !insertmacro NXS_LABEL $nxsTemp $nxsFontSmall ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 176 340 20 "$(nxsFolder)"
    ${If} $nxsInstalled == ""
      !insertmacro NXS_LABEL $nxsPath $nxsFontSmall ${NXS_TEXT} ${NXS_FIELD} ${NXS_PATH} 340 213 200 20 "$INSTDIR"
      !insertmacro NXS_PUSH 3 "browse-$nxsLang" 550 206 84 32 "$(nxsChange)" nxsBrowse
    ${Else}
      !insertmacro NXS_LABEL $nxsPath $nxsFontSmall ${NXS_TEXT} ${NXS_FIELD} ${NXS_PATH} 340 213 288 20 "$INSTDIR"
    ${EndIf}
    !insertmacro NXS_PICTURE 300 200 340 44 "field"
    !insertmacro NXS_LABEL $nxsSpace $nxsFontSmall ${NXS_MUTED} ${NXS_BG} ${NXS_STATIC} 300 252 340 20 ""
    ${If} $nxsInstalled == ""
      !insertmacro NXS_LABEL $nxsTemp $nxsFontText ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 292 280 22 "$(nxsShortcut)"
      StrCpy $0 "on"
      ${If} $nxsDesktop == "0"
        StrCpy $0 "off"
      ${EndIf}
      !insertmacro NXS_PUSH 4 "$0" 600 291 40 22 "$(nxsShortcut)" nxsToggle
      Call nxsToggleName
    ${EndIf}
    !insertmacro NXS_LABEL $nxsError $nxsFontSmall ${NXS_ERROR} ${NXS_BG} ${NXS_STATIC} 300 328 340 36 ""
    !insertmacro NXS_PUSH 1 "$R9-$nxsLang" 484 376 156 40 "$(nxsInstall)" nxsNext
    SendMessage $nxsButton1 ${WM_SETTEXT} 0 "STR:$R7"
    !insertmacro NXS_PUSH 2 "cancel-$nxsLang" 366 376 108 40 "$(nxsCancelText)" nxsCancel
    !insertmacro NXS_ARTWORK
    Call nxsShowFolder
    Call nxsCheckFolder
    !insertmacro NXS_SHOW_PAGE
  FunctionEnd

  Function nxsSetupLeave
    Call nxsCheckFolder
    ${If} $0 != ""
      Abort
    ${EndIf}
    ; Prova di scrittura vera: meglio un avviso qui che una copia interrotta a metà.
    ClearErrors
    CreateDirectory "$INSTDIR"
    GetTempFileName $1 "$INSTDIR"
    ${If} ${Errors}
      SendMessage $nxsError ${WM_SETTEXT} 0 "STR:$(nxsErrorWrite)"
      Abort
    ${EndIf}
    Delete $1
    Call nxsStopTick
  FunctionEnd

  Function nxsDone
    ${If} ${isUpdated}
      Call StartApp
      Abort
    ${EndIf}
    !insertmacro NXS_OPEN_PAGE
    !insertmacro NXS_LABEL $nxsTitle $nxsFontTitle ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 152 340 38 "$(nxsReady)"
    !insertmacro NXS_LABEL $nxsNote $nxsFontText ${NXS_MUTED} ${NXS_BG} ${NXS_STATIC} 300 196 340 64 "$(nxsReadyNote)"
    !insertmacro NXS_PUSH 1 "open-$nxsLang" 484 376 156 40 "$(nxsOpenText)" nxsOpenApp
    !insertmacro NXS_PUSH 2 "close-$nxsLang" 366 376 108 40 "$(nxsCloseText)" nxsNext
    !insertmacro NXS_ARTWORK
    !insertmacro NXS_SHOW_PAGE
  FunctionEnd

  Function nxsOpenApp
    StrCpy $nxsOpen "1"
    Call nxsNext
  FunctionEnd

  Function nxsDoneLeave
    Call nxsStopTick
    ${If} $nxsOpen == "1"
      HideWindow
      Call StartApp
    ${EndIf}
  FunctionEnd

  Function StartApp
    StrCpy $1 ""
    ${If} ${isUpdated}
      StrCpy $1 "--updated"
    ${EndIf}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function .onInstFailed
    Call nxsFailed
  FunctionEnd
!macroend

!macro NXS_ONLY_UNINSTALLER
  !insertmacro NXS_UNTEXTS
  !insertmacro NXS_PROGRESS_TEXTS "Rimozione in corso" "Bastano pochi secondi." "Uninstalling" "This takes a few seconds."

  Function un.nxsSetup
    !insertmacro NXS_OPEN_PAGE
    !insertmacro NXS_LABEL $nxsTitle $nxsFontTitle ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 152 344 38 "$(nxsRemove)"
    !insertmacro NXS_LABEL $nxsNote $nxsFontText ${NXS_MUTED} ${NXS_BG} ${NXS_STATIC} 300 196 340 64 "$(nxsRemoveNote)"
    !insertmacro NXS_PUSH 1 "remove-$nxsLang" 484 376 156 40 "$(nxsRemoveText)" un.nxsNext
    !insertmacro NXS_PUSH 2 "cancel-$nxsLang" 366 376 108 40 "$(nxsCancelText)" un.nxsCancel
    !insertmacro NXS_ARTWORK
    !insertmacro NXS_SHOW_PAGE
  FunctionEnd

  Function un.nxsDone
    !insertmacro NXS_OPEN_PAGE
    !insertmacro NXS_LABEL $nxsTitle $nxsFontTitle ${NXS_TEXT} ${NXS_BG} ${NXS_STATIC} 300 152 344 38 "$(nxsRemoved)"
    !insertmacro NXS_LABEL $nxsNote $nxsFontText ${NXS_MUTED} ${NXS_BG} ${NXS_STATIC} 300 196 340 64 "$(nxsRemovedNote)"
    !insertmacro NXS_PUSH 1 "close-$nxsLang" 532 376 108 40 "$(nxsCloseText)" un.nxsNext
    !insertmacro NXS_ARTWORK
    !insertmacro NXS_SHOW_PAGE
  FunctionEnd

  Function un.onUninstFailed
    Call un.nxsFailed
  FunctionEnd
!macroend

!macro customHeader
  !ifdef BUILD_UNINSTALLER
    !insertmacro NXS_FUNCTIONS "un." "un."
    !insertmacro NXS_ONLY_UNINSTALLER
  !else
    !insertmacro NXS_FUNCTIONS "" "."
    !insertmacro NXS_ONLY_INSTALLER
  !endif
!macroend

; ---- Agganci dell'installazione -----------------------------------------------------------------------------------

!macro customUnInstall
  SetAutoClose true
!macroend

!macro customInstall
  ${If} $nxsDesktop == "0"
    WinShell::UninstShortcut "$newDesktopLink"
    Delete "$newDesktopLink"
  ${EndIf}
!macroend

!macro customInit
  ; Anche senza finestre (/S /D=…) non si installa mai sopra file di altri.
  ${If} ${Silent}
    Call nxsOccupied
    ${If} $3 == "1"
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
  !ifdef NXS_PREVIEW
    ${GetParameters} $R0
    ${GetOptions} $R0 "/NXSLANG=" $R1
    ${IfNot} ${Errors}
      StrCpy $LANGUAGE $R1
    ${EndIf}
  !endif
!macroend

!ifdef NXS_PREVIEW
  !macro customUnInit
    ${GetParameters} $R0
    ${GetOptions} $R0 "/NXSLANG=" $R1
    ${IfNot} ${Errors}
      StrCpy $LANGUAGE $R1
    ${EndIf}
  !macroend
!endif
