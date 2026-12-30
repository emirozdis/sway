#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ ! -f native/engine.node ] || [ native/engine.cpp -nt native/engine.node ] || [ native/routing.h -nt native/engine.node ]; then
 sh native/build.sh
fi
if [ ! -f native/attention.dylib ] || [ native/attention.cpp -nt native/attention.dylib ]; then
 clang++ -std=c++17 -O3 -fblocks -dynamiclib native/attention.cpp -o native/attention.dylib
fi
