#!/bin/bash
# Films one language from the beginning: GUIDE_LANG=fr GUIDE_SCALE=1 bash art/guide/film.sh
# GUIDE_SCALE: nothing = 1280 x 720 (draft), 1 = full HD. The game must run at localhost:4101. Then: node cut.mjs
cd "$(dirname "$0")"; W=${GUIDE_WORK:-C:/dev/olympus-guide}/${GUIDE_LANG:-en}; mkdir -p "$W/shots" "$W/look"
[ "${GUIDE_SCALE:-0}" != 0 ] && FULL=--full
SLOW=$(node -e 'import("./layers.mjs").then((m) => console.log(m.LAYERS.setup.slow.toFixed(4)))')
node screens.mjs
(cd ../..; "/c/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b -P art/guide/build_setup.py -- $W $FULL --slow $SLOW >$W/setup.log 2>&1 && $W/../tools/ffmpeg.exe -y -loglevel error -framerate 30 -start_number 1 -i $W/setup/%04d.jpg -c:v libx264 -crf 14 -pix_fmt yuv420p -vf scale=out_color_matrix=bt709:out_range=tv $W/shots/setup.mp4) &
node shoot.mjs quiz & node shoot.mjs lobby theatre bring & node shoot.mjs host doors origin treasury hall & wait
node layers.mjs all
