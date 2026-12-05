@echo off
setlocal
pushd "%~dp0"
if errorlevel 1 exit /b 1

if not exist "VERSION" (
    echo [ERROR] VERSION file not found.
    popd
    exit /b 1
)

set /p version=<VERSION

if not defined version (
    echo [ERROR] VERSION file is empty.
    popd
    exit /b 1
)

docker build --tag market-simulation-server:%version% --file Dockerfile .
set "BUILD_EXIT_CODE=%ERRORLEVEL%"

popd
exit /b %BUILD_EXIT_CODE%
