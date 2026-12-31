import * as THREE from 'three';

export type Ring = [number, number][];
export type Opening = {
  points: Ring;
  door: boolean;
  swing?: 1 | -1; // Signed swing around the first jamb, in model coordinates.
  kind?: 'entrance' | 'sliding' | 'swing';
};

const point = ([x, y]: number[]) => new THREE.Vector3(x, -y, 0);

// Work in metres along each edge, with Z up. Profiles and colours illustrate
// the brochure finish schedule. They are not construction specifications.
export function unitFittings(scale: number) {
  const group = new THREE.Group();
  const cube = new THREE.BoxGeometry();
  const surface = (color: number, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness: .55 });
  const metal = surface(0x465969, .25);
  const aluminium = surface(0x324a58, .25);
  const tile = surface(0x98acb1);
  const grout = surface(0xc5d1d2);
  const wood = surface(0xa7663f);
  const oak = surface(0xe4af72);
  const jamb = surface(0x92613b);
  const leaves: { pivot: THREE.Group; sign: number }[] = [];
  const trim = surface(0x653e2a);
  const handle = surface(0xead6ae, .32);
  const glass = new THREE.MeshStandardMaterial({
    color: 0x399aaa, opacity: .30, transparent: true, depthWrite: false,
    roughness: .18, side: THREE.DoubleSide,
  });

  function along(a: THREE.Vector3, b: THREE.Vector3) {
    const edge = new THREE.Group();
    const delta = b.clone().sub(a);
    edge.position.copy(a);
    edge.rotation.z = Math.atan2(delta.y, delta.x);
    edge.scale.setScalar(scale);
    group.add(edge);
    function box(mat: THREE.Material, x: number, y: number, z: number,
      width: number, depth: number, height: number, parent = edge) {
      const part = new THREE.Mesh(cube, mat);
      part.position.set(x, y, z);
      part.scale.set(width, depth, height);
      parent.add(part);
    }
    return { edge, box, length: delta.length() / scale };
  }

  function rail(a: THREE.Vector3, b: THREE.Vector3) {
    const { box, length: w } = along(a, b);
    box(metal, w/2, 0, 1.08, w, .055, .05);
    box(metal, w/2, 0, .12, w, .035, .04);
    const count = Math.ceil(w/.115);
    for (let i = 0; i <= count; i++) {
      const post = i % 8 === 0 || i === count;
      box(metal, w*i/count, 0, post ? .54 : .6, post ? .045 : .018, .03, post ? 1.08 : .93);
    }
  }

  function balcony(outline: Ring, sides: boolean[]) {
    const [a,b,c,d] = outline.map(point);
    const { box, length: w } = along(a,b);
    const depth = a.distanceTo(d)/scale;
    const dir = b.clone().sub(a).cross(d.clone().sub(a)).z > 0 ? 1 : -1;
    box(grout, w/2, dir*depth/2, -.044, w, depth, .1);
    const nx = Math.ceil(w/.45), ny = Math.ceil(depth/.45);
    for (let x=0; x<nx; x++) for (let y=0; y<ny; y++) {
      box(tile, (x+.5)*w/nx, dir*(y+.5)*depth/ny, .01, w/nx-.01, depth/ny-.01, .008);
    }
    rail(a,b);
    if (sides[0]) rail(a,d);
    if (sides[1]) rail(b,c);
  }

  function door({ points, kind, swing }: Opening) {
    if (!kind && !swing) return;
    const corners = points.map(point);
    const [a,b,c,d] = corners;
    const across = a.distanceTo(b) > b.distanceTo(c);
    const mid = (a: THREE.Vector3, b: THREE.Vector3) => a.clone().lerp(b,.5);
    const { edge, box, length: w } = across ? along(mid(a,d),mid(b,c)) : along(mid(a,b),mid(d,c));
    if (swing) {
      const depth = Math.min(a.distanceTo(b), b.distanceTo(c))/scale;
      for (const x of [.025, w-.025]) box(jamb, x, 0, 1.05, .05, depth+.018, 2.1);
      box(jamb, w/2, 0, 2.075, w-.1, depth+.018, .05);
      const pivot = new THREE.Group();
      pivot.position.set(.055, swing*depth/2, 0);
      edge.add(pivot);
      leaves.push({ pivot, sign: swing });
      const width = w-.11;
      box(oak, width/2, 0, 1.025, width, .038, 2.036, pivot);
      for (const side of [-1, 1]) {
        box(jamb, width-.08, side*.022, 1, .045, .012, .115, pivot);
        box(metal, width-.08, side*.041, 1.02, .023, .036, .023, pivot);
        box(metal, width-.13, side*.058, 1.02, .12, .019, .022, pivot);
      }
      return;
    }
    const entry = kind === 'entrance';
    const frame = entry ? trim : aluminium;
    for (const x of [.025, w-.025]) box(frame, x, 0, 1.05, .05, .125, 2.1);
    box(frame, w/2, 0, 2.075, w-.1, .125, .05);
    if (entry) {
      box(wood, w/2, 0, 1.025, w-.1, .05, 2.05);
      for (const side of [-1, 1]) {
        box(trim, .18, side*.029, 1.025, .012, .01, 2.05);
        box(handle, w/2, side*.03, 1.55, .04, .02, .04);
        box(handle, .125, side*.035, 1, .06, .025, .2);
        box(handle, .18, side*.065, 1.04, .16, .04, .026);
      }
      return;
    }
    const sliding = kind === 'sliding';
    box(frame, w/2, 0, .025, w, .13, .05);
    const divider = sliding ? w/2 : w*.41;
    for (const [left,right,y] of [[.05,divider,sliding ? -.028 : 0],[divider,w-.05,sliding ? .028 : 0]]) {
      const centre = (left+right)/2;
      box(glass, centre, y, 1.05, right-left-.06, .012, 1.91);
      for (const x of [left+.015,right-.015]) box(frame, x, y, 1.05, .03, .05, 2);
      for (const z of [.075,2.025]) box(frame, centre, y, z, right-left-.06, .05, .05);
    }
    for (const side of [-1,1]) box(metal, divider+.06, side*.06, 1.04, .035, .04, .29);
  }

  function setSwing(degrees: number) {
    for (const {pivot, sign} of leaves) pivot.rotation.z = sign * THREE.MathUtils.degToRad(degrees);
  }

  return { group, balcony, door, setSwing, dispose() {
    cube.dispose();
    for (const mat of [metal, aluminium, tile, grout, wood, oak, jamb, trim, handle, glass]) mat.dispose();
  }};
}
