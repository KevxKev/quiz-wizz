#!/bin/bash
# Films everything again: bash art/guide/film.sh  (GUIDE_SCALE=1 for full HD, 2 for 4K)
cd "$(dirname "$0")"; W=${GUIDE_WORK:-C:/dev/olympus-guide}
[ "${GUIDE_SCALE:-0}" != 0 ] && FULL=--full
(cd ../..; "/c/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b -P art/guide/build_setup.py -- $W $FULL >$W/setup.log 2>&1 && $W/tools/ffmpeg.exe -y -loglevel error -framerate 30 -start_number 1 -i $W/setup/%04d.jpg -c:v libx264 -crf 15 -pix_fmt yuv420p -vf scale=out_color_matrix=bt709:out_range=tv $W/shots/setup.mp4) &
node shoot.mjs quiz & node shoot.mjs lobby theatre bring & node shoot.mjs host doors origin treasury & wait
node layers.mjs all
