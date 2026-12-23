import * as THREE from 'three';

export interface NavNode {
  id: string;
  x: number;
  z: number;
  neighbors: string[];
}

/**
 * Hand-verified collision-free Waypoint NavGraph covering the entire rooftop complex:
 * - Main roof deck (outside shack walls X=2.2..7.6, Z=1.8..7.4)
 * - Exact shack doorway corridor at X=2.2, Z=4.0 (Z in [3.1..4.9])
 * - Catwalk bridge (X=0, Z in [-7.8..-19.0])
 * - Neighboring helipad & transmitter beacon (-5.2, -29.8)
 * - West stairs & lower terrace
 */
const NAV_NODES: NavNode[] = [
  // Main roof
  { id: 'main_center', x: -0.4, z: -2.0, neighbors: ['main_south', 'main_west', 'main_east_north', 'bridge_entry', 'shack_approach'] },
  { id: 'main_south', x: -0.6, z: 3.6, neighbors: ['main_center', 'main_west', 'shack_approach'] },
  { id: 'main_west', x: -4.8, z: -1.8, neighbors: ['main_center', 'main_south', 'main_nw', 'stairs_top'] },
  { id: 'main_nw', x: -4.8, z: -5.8, neighbors: ['main_west', 'bridge_entry'] },
  { id: 'main_east_north', x: 2.8, z: -3.2, neighbors: ['main_center', 'bridge_entry', 'hvac_front', 'shack_north_pass'] },
  { id: 'hvac_front', x: 4.5, z: -2.4, neighbors: ['main_east_north', 'shack_north_pass'] },
  { id: 'shack_north_pass', x: 1.0, z: 0.5, neighbors: ['main_center', 'main_east_north', 'hvac_front', 'shack_approach'] },

  // Shack threshold & interior (guarantees characters walk cleanly THROUGH the open doorway!)
  { id: 'shack_approach', x: 0.9, z: 4.0, neighbors: ['main_center', 'main_south', 'shack_north_pass', 'shack_doorway'] },
  { id: 'shack_doorway', x: 2.2, z: 4.0, neighbors: ['shack_approach', 'shack_inside'] },
  { id: 'shack_inside', x: 3.7, z: 4.0, neighbors: ['shack_doorway', 'shack_desk_n', 'shack_desk_s'] },
  { id: 'shack_desk_n', x: 4.6, z: 3.1, neighbors: ['shack_inside', 'shack_desk_s'] },
  { id: 'shack_desk_s', x: 4.6, z: 5.5, neighbors: ['shack_inside', 'shack_desk_n'] },

  // Catwalk bridge
  { id: 'bridge_entry', x: 0.0, z: -7.8, neighbors: ['main_center', 'main_nw', 'main_east_north', 'bridge_mid'] },
  { id: 'bridge_mid', x: 0.0, z: -13.5, neighbors: ['bridge_entry', 'bridge_exit'] },
  { id: 'bridge_exit', x: 0.0, z: -19.2, neighbors: ['bridge_mid', 'heli_north'] },

  // Neighboring rooftop & helipad
  { id: 'heli_north', x: 0.0, z: -22.2, neighbors: ['bridge_exit', 'heli_center', 'heli_west', 'heli_east'] },
  { id: 'heli_center', x: 0.0, z: -27.5, neighbors: ['heli_north', 'heli_west', 'heli_east', 'heli_beacon'] },
  { id: 'heli_west', x: -4.2, z: -25.2, neighbors: ['heli_north', 'heli_center', 'heli_beacon'] },
  { id: 'heli_east', x: 4.6, z: -26.5, neighbors: ['heli_north', 'heli_center'] },
  { id: 'heli_beacon', x: -4.0, z: -29.2, neighbors: ['heli_center', 'heli_west'] },

  // West stairs & lower terrace
  { id: 'stairs_top', x: -7.6, z: 0.3, neighbors: ['main_west', 'stairs_mid'] },
  { id: 'stairs_mid', x: -9.5, z: 0.3, neighbors: ['stairs_top', 'terrace_center'] },
  { id: 'terrace_center', x: -12.2, z: 0.5, neighbors: ['stairs_mid'] },
];

const NODE_MAP = new Map<string, NavNode>();
for (const n of NAV_NODES) NODE_MAP.set(n.id, n);

export function findNearestNavNode(x: number, z: number): NavNode {
  let best = NAV_NODES[0];
  let bestDistSq = Infinity;
  for (const n of NAV_NODES) {
    const dSq = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = n;
    }
  }
  return best;
}

export function getNavNode(id: string): NavNode | undefined {
  return NODE_MAP.get(id);
}

/**
 * Lightweight A* shortest path over the rooftop Waypoint NavGraph (~23 nodes, <0.01 ms per query).
 * Returns world-space XZ waypoints ending precisely at (goalX, goalZ).
 */
export function computeNavPath(
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
): THREE.Vector2[] {
  const startNode = findNearestNavNode(startX, startZ);
  const goalNode = findNearestNavNode(goalX, goalZ);

  if (startNode.id === goalNode.id) {
    return [new THREE.Vector2(goalX, goalZ)];
  }

  const openSet = new Set<string>([startNode.id]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startNode.id, 0]]);
  const fScore = new Map<string, number>([
    [startNode.id, Math.hypot(goalNode.x - startNode.x, goalNode.z - startNode.z)],
  ]);

  while (openSet.size > 0) {
    let curId = '';
    let lowestF = Infinity;
    for (const id of openSet) {
      const f = fScore.get(id) ?? Infinity;
      if (f < lowestF) {
        lowestF = f;
        curId = id;
      }
    }
    if (curId === goalNode.id) {
      const path: THREE.Vector2[] = [];
      let trace: string | undefined = curId;
      while (trace && trace !== startNode.id) {
        const nd = NODE_MAP.get(trace)!;
        path.unshift(new THREE.Vector2(nd.x, nd.z));
        trace = cameFrom.get(trace);
      }
      // Replace/append final exact target coordinate
      const last = path[path.length - 1];
      if (!last || Math.hypot(last.x - goalX, last.y - goalZ) > 0.35) {
        path.push(new THREE.Vector2(goalX, goalZ));
      }
      return path;
    }

    openSet.delete(curId);
    const cur = NODE_MAP.get(curId)!;
    const curG = gScore.get(curId) ?? Infinity;

    for (const nid of cur.neighbors) {
      const nb = NODE_MAP.get(nid);
      if (!nb) continue;
      const tentativeG = curG + Math.hypot(nb.x - cur.x, nb.z - cur.z);
      if (tentativeG < (gScore.get(nid) ?? Infinity)) {
        cameFrom.set(nid, curId);
        gScore.set(nid, tentativeG);
        fScore.set(nid, tentativeG + Math.hypot(goalNode.x - nb.x, goalNode.z - nb.z));
        openSet.add(nid);
      }
    }
  }

  return [new THREE.Vector2(goalNode.x, goalNode.z), new THREE.Vector2(goalX, goalZ)];
}
