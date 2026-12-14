@echo off
rem ROX Training Ground sampler (read-only). Pass args through, or answer the prompts.
chcp 65001 >nul
set "PY=%~dp0..\runtime\python\python.exe"
if not "%~1"=="" (
  "%PY%" "%~dp0sample_training.py" %*
  goto :end
)
set /p TESTID=test-id (e.g. T1-normal-nobuff): 
set /p REPEAT=repeat (1,2,3...): 
set /p PRESET=preset (Small/Med/Large): 
set /p TARGET=target (e.g. Phreeoni Lv.160): 
"%PY%" "%~dp0sample_training.py" --test-id "%TESTID%" --repeat %REPEAT% --preset %PRESET% --target "%TARGET%"
:end
pause
