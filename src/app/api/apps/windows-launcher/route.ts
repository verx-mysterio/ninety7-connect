import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function resolveOrigin(req: Request): string {
  const { searchParams, origin } = new URL(req.url);
  const custom = searchParams.get("origin");
  if (custom && /^https?:\/\//i.test(custom)) {
    return custom.replace(/\/+$/, "");
  }
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto") || "https";
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return origin;
}

export async function GET(req: Request) {
  const appUrl = resolveOrigin(req);
  const safeUrl = appUrl.replace(/["'`$&|;<>^]/g, "");

  const cmdScript = `@echo off
setlocal
title Ninety7 Connect - Windows Desktop App Installer
echo.
echo Installing Ninety7 Connect Desktop App for:
echo   ${safeUrl}
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$url = '${safeUrl}';" ^
  "$edge = @((Join-Path $env:ProgramFiles 'Microsoft\\Edge\\Application\\msedge.exe'), (Join-Path ${"${env:ProgramFiles(x86)}"} 'Microsoft\\Edge\\Application\\msedge.exe'), (Join-Path $env:ProgramFiles 'Google\\Chrome\\Application\\chrome.exe'), (Join-Path $env:LOCALAPPDATA 'Google\\Chrome\\Application\\chrome.exe')) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1;" ^
  "if (-not $edge) { Start-Process $url; exit 0 };" ^
  "$appDir = Join-Path $env:LOCALAPPDATA 'Ninety7Connect';" ^
  "New-Item -ItemType Directory -Force -Path $appDir | Out-Null;" ^
  "$icoPath = Join-Path $appDir 'ninety7-v5.ico';" ^
  "try { Invoke-WebRequest -Uri ($url + '/brand-icon.ico?v=5') -OutFile $icoPath -UseBasicParsing -TimeoutSec 10 } catch {};" ^
  "$iconLoc = if (Test-Path $icoPath) { $icoPath + ',0' } else { $edge + ',0' };" ^
  "$ws = New-Object -ComObject WScript.Shell;" ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$startMenu = [Environment]::GetFolderPath('Programs');" ^
  "foreach ($dir in @($desktop, $startMenu)) {" ^
  "  if (Test-Path $dir) {" ^
  "    $lnkFile = Join-Path $dir 'Ninety7 Connect.lnk';" ^
  "    if (Test-Path $lnkFile) { Remove-Item -Force $lnkFile -ErrorAction SilentlyContinue };" ^
  "    $lnk = $ws.CreateShortcut($lnkFile);" ^
  "    $lnk.TargetPath = $edge;" ^
  "    $lnk.Arguments = ('--app=' + $url + ' --class=Ninety7Connect');" ^
  "    $lnk.WorkingDirectory = $env:USERPROFILE;" ^
  "    $lnk.Description = 'Ninety7 Connect - School Sharing Desktop App';" ^
  "    $lnk.IconLocation = $iconLoc;" ^
  "    $lnk.Save();" ^
  "  }" ^
  "}" ^
  "try { Start-Process -FilePath 'ie4uinit.exe' -ArgumentList '-show' -WindowStyle Hidden } catch {};" ^
  "Start-Process -FilePath $edge -ArgumentList ('--app=' + $url + ' --class=Ninety7Connect');"

echo.
echo Desktop ^& Start Menu shortcuts created! Ninety7 Connect is opening now.
timeout /t 3 >nul
`;

  return new NextResponse(cmdScript.replace(/\n/g, "\r\n"), {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="Ninety7-Connect-Windows-Setup.cmd"',
      "Cache-Control": "no-store",
    },
  });
}
