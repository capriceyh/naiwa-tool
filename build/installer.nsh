; 卸载时清掉 app 自己写进 HKCU 的右键菜单和「发送到」快捷方式。
; 不清理的话，卸载后右键菜单还在，点了指向一个已经不存在的 exe。
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\NaiwaEat"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\NaiwaEat"
  Delete "$APPDATA\Microsoft\Windows\SendTo\喂给奶蛙.lnk"
!macroend
