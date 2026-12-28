#!/bin/bash
# Tries the camera without Windows: builds it with MinGW and runs it in Wine.
#   apt-get install g++-mingw-w64-x86-64 wine
# Registers it, finds it as a video program does, and checks the picture with the app closed
# and sending. (The real one is built by Visual Studio: see build.rs.)
set -e
here=$(cd "$(dirname "$0")" && pwd); s="$here/../softcam"; t=$(mktemp -d); cd "$t"
cxx="x86_64-w64-mingw32-g++-posix"
$cxx -std=c++17 -O2 -fpermissive -w -DUNICODE -D_UNICODE -DNDEBUG -DWIN32 -include "$here/compat.h" -I"$s/baseclasses" -I"$s" -I"$s/softcam" -shared -static -o cam.dll "$s"/baseclasses/*.cpp "$s"/softcamcore/*.cpp "$s"/softcam/*.cpp "$here/stub.cpp" "$s/softcam/softcam.def" -lstrmiids -lwinmm -lole32 -loleaut32 -luuid -ladvapi32 -luser32 -lgdi32
$cxx -O2 -w -static -o test.exe "$here/camtest.cpp" -lstrmiids -lole32 -loleaut32 -luuid
w="env -i HOME=$t PATH=/usr/bin:/bin WINEPREFIX=$t/wine WINEARCH=win64 WINEDEBUG=-all"
timeout 150 $w wineboot -i >/dev/null 2>&1
timeout 60 $w wine regsvr32 cam.dll
echo "--- the app closed: a dark picture"; timeout 60 $w wine test.exe recv 2
echo "--- the app sending: blue above, green below"; timeout 60 $w wine test.exe send cam.dll 10 > sent.txt 2>&1 &
sleep 3; timeout 60 $w wine test.exe recv 3; wait; cat sent.txt
echo "--- opened first, then the app starts, stops and starts again"
timeout 60 $w wine test.exe recv 14 > got.txt 2>&1 &
sleep 3; timeout 60 $w wine test.exe send cam.dll 3 >/dev/null; sleep 3; timeout 60 $w wine test.exe send cam.dll 3 > /dev/null; wait; cat got.txt
rm -rf "$t"
