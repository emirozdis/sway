#!/bin/sh
set -eu
cd "$(dirname "$0")"
c++ -std=c++20 -O3 -DNDEBUG -I"$(dirname "$(command -v node)")/../include/node" -bundle -undefined dynamic_lookup engine.cpp -o engine.node -framework CoreAudio -framework AudioToolbox -framework CoreFoundation
