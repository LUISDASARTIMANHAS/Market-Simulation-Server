#!/bin/bash

if [ ! -f "VERSION" ]; then
    echo "[ERROR] VERSION file not found."
    exit 1
fi

version=$(<VERSION)

if [ -z "$version" ]; then
    echo "[ERROR] VERSION file is empty."
    exit 1
fi

docker build --tag market-simulation-server:"$version" --file Dockerfile .

exit $?
