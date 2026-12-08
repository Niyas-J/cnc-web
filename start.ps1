# CNC PCB Studio - Local Development Launcher
Write-Host "Starting CNC PCB Studio Backend (FastAPI on :8000)..." -ForegroundColor Green
$backend = Start-Process -FilePath ".\backend\.venv\Scripts\python.exe" -ArgumentList "-m uvicorn backend.app.main:app --host 127.0.0.1 --port 8000" -PassThru

Write-Host "Starting CNC PCB Studio Frontend (Vite on :5173)..." -ForegroundColor Green
Set-Location frontend
npm run dev
Set-Location ..

if ($backend -and !$backend.HasExited) {
    Stop-Process -Id $backend.Id -Force
}
