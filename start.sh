#!/usr/bin/env bash
cd "$(dirname "$0")" && npm run build && exec python3 server/serve.py
