; Adds the pages electron-builder leaves out, in plain words.
!ifndef BUILD_UNINSTALLER
  !define MUI_LICENSEPAGE_CHECKBOX
  !define MUI_LICENSEPAGE_CHECKBOX_TEXT "I agree to the terms"
  !define MUI_FINISHPAGE_TITLE "Wickstorm is ready"
  !define MUI_FINISHPAGE_TEXT "You'll find Wickstorm in the Start menu and on your desktop."
  !define MUI_FINISHPAGE_RUN_TEXT "Launch Wickstorm"
!endif

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Wickstorm"
  !define MUI_WELCOMEPAGE_TEXT "This installs Wickstorm, a trading simulator with play money.$\r$\n$\r$\nIt takes about a minute and only changes your own Windows account, so you don't need an administrator.$\r$\n$\r$\nClick Next to continue."
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Only for this Windows user, so there's no extra question and no administrator prompt.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
