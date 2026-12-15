$ErrorActionPreference = 'Stop'
$taskBrowser = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
if (!(Test-Path -LiteralPath $taskBrowser)) { $taskBrowser = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' }
$taskProfile = Join-Path $env:LOCALAPPDATA 'InterviewPilotCourseBrowser'
Start-Process -FilePath $taskBrowser -ArgumentList @('--proxy-server=http://127.0.0.1:18888', ('--user-data-dir="' + $taskProfile + '"'), 'http://172.17.187.10') -WindowStyle Normal
