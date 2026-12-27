set -e
cd /home/claude/pegasushyper.com; U=/mnt/user-data/uploads; T="python3 -I tools/mejorar_fotos.py"
$T NBDEL1825 $U/51114617-*.avif $U/4bdf039e-*.avif $U/826323b8-*.avif $U/7e8805b6-*.avif $U/d360bdae-*.avif $U/12548092-*.avif
$T NBLEN605 /home/claude/e16/{6,5,1,7,3,8}.png
$T NBLEN901 /home/claude/v15/{1,0,2,3}.png
$T NBACE400 $U/{e607c0bc,8b96d00e,86a714cd,f29ed6a6}-image.png
$T NBACE800 $U/{2d70091e,cf46c227,cdf51b25,e2c6547e,6e26c461}-image.webp --tapar 462,145,573,252@2
$T NBTOS848 $U/{d8914954,03f23190,af5a81b4,7b71d02a,6d5a6ee4,6da4f156}-image.png
$T NBDEL1823 $U/be4392d4-*.avif $U/15658f3a-*.avif $U/4b4773ee-*.avif $U/b1211e42-*.avif $U/fafa241f-*.avif
$T NBDEL605 $U/f6ce7d98-*.avif $U/69edcb8a-*.avif $U/efca37ff-*.avif $U/148ba349-*.avif $U/35cbdb54-*.avif $U/a9d01dc2-*.avif
$T NBDEL1821 $U/21d8ede8-*.avif $U/8c005d44-*.avif $U/90c6408d-*.avif $U/eaa373c1-*.avif $U/988742d2-*.avif $U/e677f78b-*.avif
cp_g(){ src=$1; n=$2; shift 2; for d in "$@"; do cp public/img/$src.jpg public/img/$d.jpg; for k in $(seq 2 $n); do cp public/img/$src-$k.jpg public/img/$d-$k.jpg; done; done; }
cp_g NBDEL1825 6 NBDEL604 NBDEL1809 NBDEL000
cp_g NBLEN605 6 NBLEN811
cp_g NBDEL1823 5 NBDEL600
cp_g NBDEL1821 6 NBDEL603 NBDEL802
$T NBTOS002 $U/{a057fbfb,49ec4081,b89571e8}-image.png
$T NBTOS643 $U/a00033fb-image.png /home/claude/tec/1.png $U/52e48c20-image.jpg
$T NBTOS846 /home/claude/a40m/main.jpg $U/ec388690-image.jpg $U/3bb91817-9116271.avif $U/092e10df-image.jpg $U/12a8307b-image.jpg
cp_g NBTOS846 5 NBTOS641 NBTOS842
$T NBTOS845 $U/aa947746-Tecra_A60-M_06.avif $U/19eb50b5-image.webp $U/a864abc9-image.png /home/claude/a60/front.jpg
cp_g NBTOS845 4 NBTOS852 NBTOS001 NBTOS000
$T NBHP731 $U/22165df8-image.jpg $U/7a7d6a22-image.webp
$T NBHP806 $U/bb156842-image.webp $U/d0279114-image.webp $U/c511dd42-image.webp
