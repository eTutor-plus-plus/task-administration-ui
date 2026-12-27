import { DfmEdge, DfmGraph, DfmNode } from './dfm-graph.model';

export interface LayoutNode extends DfmNode {
  x?: number;
  y?: number;
}

export interface LayoutLink {
  source: string | LayoutNode;
  target: string | LayoutNode;
  connectionType: string;
  optional: boolean;
  label?: string | null;
  parallelOffset?: number;
  // distance by which the layout moved the description along the edge
  labelShift?: number;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const LEVEL_GAP = 90;
const TREE_GAP = 140;
export const MAX_FACT_WIDTH = 320;

/**
 * Approximate rendered width of a node including its label.
 */
export function labelWidth(node: DfmNode): number {
  if (node.type === 'FACT') {
    const longest = Math.max(node.label.length * 8, ...node.details.map(detail => detail.length * 6.5 + 20));
    return Math.min(MAX_FACT_WIDTH, Math.max(130, longest + 24));
  }
  if (node.type === 'DESCRIPTIVE')
    return Math.max(110, node.label.length * 6.6 + 12);
  return Math.max(44, node.label.length * 6.6 + 12);
}

function factHalfHeight(node: DfmNode): number {
  return (35 + node.details.length * 20) / 2;
}

export const SHARED_RING_GAP = 4;

/**
 * Whether the node is drawn as a circle: levels, shared hierarchies and cross-dimensional attributes.
 */
export function isCircleNode(node: DfmNode): boolean {
  return node.type === 'LEVEL' || node.type === 'SHARED' || node.type === 'CROSS';
}

/**
 * Approximate bounding box of a positioned node including its name.
 */
export function nodeBounds(node: LayoutNode, padding = 0): Bounds {
  const x = node.x ?? 0;
  const y = node.y ?? 0;
  const radius = node.type === 'CROSS' ? LEVEL_RADIUS + SHARED_RING_GAP : LEVEL_RADIUS;
  let halfWidth = Math.max(radius, node.label.length * 3.3 + 3);
  let top = -radius;
  let bottom = node.type === 'CROSS' ? 36 : 26;
  if (node.type === 'FACT') {
    halfWidth = Math.max(60, labelWidth(node) / 2);
    top = -factHalfHeight(node);
    bottom = factHalfHeight(node);
  } else if (node.type === 'DESCRIPTIVE') {
    halfWidth = Math.max(50, node.label.length * 3.3 + 3);
    bottom = 10;
  }
  return {left: x - halfWidth - padding, top: y + top - padding, right: x + halfWidth + padding, bottom: y + bottom + padding};
}

const SELF_LOOP_HEIGHT = 38;
const SELF_LOOP_HALF_WIDTH = 26;
const SELF_LOOP_HALF_GAP = 6;
const MAX_LOOP_CLEARANCE = 70 * Math.PI / 180;
export const LEVEL_RADIUS = 10;
const LABEL_MARGIN = 9;
const LABEL_HALF_HEIGHT = 7;
const LABEL_CHAR_WIDTH = 6.6;
// room that an edge description is given around its text, so that it does not touch its neighbours
const LABEL_BOX_HALF_HEIGHT = 9;
const LABEL_BOX_PADDING = 3;

type LinkEnd = string | { id: string };

function endId(end: LinkEnd): string {
  return typeof end === 'string' ? end : end.id;
}

/**
 * A self-loop connects a level to itself (recursive hierarchy).
 */
export function isSelfLink(link: { source: LinkEnd; target: LinkEnd }): boolean {
  return endId(link.source) === endId(link.target);
}

export interface SelfLoopShape {
  path: string;
  start: {x: number; y: number};
  first: {x: number; y: number};
  second: {x: number; y: number};
  end: {x: number; y: number};
  markerStart: {x: number; y: number};
  markerEnd: {x: number; y: number};
  labelX: number;
  labelY: number;
  bounds: Bounds;
}

/**
 * Geometry of a self-loop at a positioned node. The loop points upwards (the name of a level hangs below the node)
 * and as far away from the connected edges as possible.
 */
export function selfLoopShape(node: LayoutNode, links: LayoutLink[], label?: string | null,
                              offset = 0): SelfLoopShape {
  const x = node.x ?? 0;
  const y = node.y ?? 0;

  const neighborAngles: number[] = [];
  for (const link of links) {
    if (isSelfLink(link) || typeof link.source === 'string' || typeof link.target === 'string')
      continue;
    const other = link.source === node ? link.target : link.target === node ? link.source : null;
    if (other)
      neighborAngles.push(Math.atan2((other.y ?? 0) - y, (other.x ?? 0) - x));
  }

  // among the upward directions the one with the largest angular distance to all connected edges wins;
  // without a clear difference the loop points straight up
  let bestAngle = -Math.PI / 2;
  let bestScore = -Infinity;
  for (let degrees = -150; degrees <= -30; degrees += 5) {
    const angle = degrees * Math.PI / 180;
    const clearance = Math.min(MAX_LOOP_CLEARANCE, ...neighborAngles.map(other => Math.abs(Math.atan2(Math.sin(angle - other), Math.cos(angle - other)))));
    const score = clearance - Math.abs(angle + Math.PI / 2) * 0.01;
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  const dirX = Math.cos(bestAngle);
  const dirY = Math.sin(bestAngle);
  const perpX = -dirY;
  const perpY = dirX;

  const radius = node.type === 'SHARED' ? LEVEL_RADIUS + SHARED_RING_GAP : LEVEL_RADIUS;
  const startAlong = Math.sqrt(radius * radius - SELF_LOOP_HALF_GAP * SELF_LOOP_HALF_GAP);
  const controlAlong = radius + SELF_LOOP_HEIGHT + offset;
  const point = (across: number, along: number) => ({x: x + perpX * across + dirX * along, y: y + perpY * across + dirY * along});
  const start = point(-SELF_LOOP_HALF_GAP, startAlong);
  const end = point(SELF_LOOP_HALF_GAP, startAlong);
  const first = point(-SELF_LOOP_HALF_WIDTH, controlAlong);
  const second = point(SELF_LOOP_HALF_WIDTH, controlAlong);
  const path = `M ${start.x} ${start.y} C ${first.x} ${first.y}, ${second.x} ${second.y}, ${end.x} ${end.y}`;

  const tip = 0.75 * controlAlong + 0.25 * startAlong;
  const halfWidth = (label?.length ?? 0) * LABEL_CHAR_WIDTH / 2;
  const extent = Math.abs(dirX) * halfWidth + Math.abs(dirY) * LABEL_HALF_HEIGHT;
  let labelCenter = point(0, tip + LABEL_MARGIN + extent);
  const outermostOffset = Math.max(0, ...links.filter(link => isSelfLink(link) && endId(link.source) === node.id)
    .map(link => link.parallelOffset ?? 0));
  if (offset < outermostOffset) {
    const outerControl = radius + SELF_LOOP_HEIGHT + outermostOffset + 4;
    const outerLeft = Math.min(start.x, end.x, point(-SELF_LOOP_HALF_WIDTH, outerControl).x,
      point(SELF_LOOP_HALF_WIDTH, outerControl).x);
    labelCenter = {x: outerLeft - halfWidth - LABEL_MARGIN, y: point(0, tip).y};
  }
  const xs = [start.x, end.x, first.x, second.x];
  const ys = [start.y, end.y, first.y, second.y];
  // a loop without a role has no label that needs room
  if (label) {
    xs.push(labelCenter.x - halfWidth, labelCenter.x + halfWidth);
    ys.push(labelCenter.y - LABEL_HALF_HEIGHT, labelCenter.y + LABEL_HALF_HEIGHT);
  }

  return {
    path,
    start,
    first,
    second,
    end,
    markerStart: point(0, tip - 5),
    markerEnd: point(0, tip + 5),
    labelX: labelCenter.x,
    labelY: labelCenter.y,
    bounds: {left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys)}
  };
}

/**
 * Distance from the center of a node to its border in the direction (unitX, unitY).
 */
export function borderDistance(node: LayoutNode, unitX: number, unitY: number): number {
  if (node.type === 'SHARED')
    return LEVEL_RADIUS + SHARED_RING_GAP;
  if (isCircleNode(node))
    return LEVEL_RADIUS;
  const halfWidth = node.type === 'FACT' ? labelWidth(node) / 2 : 50;
  const halfHeight = node.type === 'FACT' ? factHalfHeight(node) : 10;
  const horizontal = Math.abs(unitX) < 1e-9 ? Infinity : halfWidth / Math.abs(unitX);
  const vertical = Math.abs(unitY) < 1e-9 ? Infinity : halfHeight / Math.abs(unitY);
  return Math.min(horizontal, vertical);
}

/**
 * Center of the description of an edge between two positioned nodes.
 * <p>
 * Optional edges keep their middle free for the marker; convergence edges reserve space at the target for the arrow.
 * The layout may move the description along the edge to keep it clear of other edges.
 */
export function edgeLabelCenter(link: { label?: string | null; optional: boolean; connectionType: string; labelShift?: number; parallelOffset?: number },
                                source: LayoutNode, target: LayoutNode, shift = link.labelShift ?? 0): { x: number; y: number } {
  const sx = source.x ?? 0, sy = source.y ?? 0, tx = target.x ?? 0, ty = target.y ?? 0;
  const length = Math.hypot(tx - sx, ty - sy) || 1;
  const unitX = (tx - sx) / length, unitY = (ty - sy) / length;
  const px = -unitY, py = unitX;
  const withCurve = (x: number, y: number, fraction: number) => {
    const offset = (link.parallelOffset ?? 0) * 4 * fraction * (1 - fraction);
    return {x: x + px * offset, y: y + py * offset};
  };
  const startClip = borderDistance(source, unitX, unitY);
  const endClip = borderDistance(target, -unitX, -unitY) + (link.connectionType === 'CONVERGENCE' ? 12 : 0);
  const visibleLength = length - startClip - endClip;
  const visibleMiddleX = (sx + tx) / 2 + unitX * (startClip - endClip) / 2;
  const visibleMiddleY = (sy + ty) / 2 + unitY * (startClip - endClip) / 2;
  const labelHalfWidth = (link.label?.length ?? 0) * LABEL_CHAR_WIDTH / 2;
  const dirX = ty < sy ? -unitX : unitX, dirY = Math.abs(unitY);
  const extent = Math.abs(dirX) * labelHalfWidth + Math.abs(dirY) * LABEL_HALF_HEIGHT;
  const reserveMiddle = link.optional;
  if (reserveMiddle ? LABEL_MARGIN + 2 * extent + 2 > visibleLength / 2 : 2 * extent + 2 > visibleLength) {
    const side = Math.abs(py) > 1e-6 ? (py > 0 ? -1 : 1) : unitY > 0 ? 1 : -1;
    const offset = LABEL_MARGIN + Math.abs(px) * labelHalfWidth + Math.abs(py) * LABEL_HALF_HEIGHT;
    return withCurve(visibleMiddleX + px * side * offset, visibleMiddleY + py * side * offset,
      (startClip + length - endClip) / (2 * length));
  }
  // position along the edge, measured from the center of the source
  const middle = (startClip + length - endClip) / 2;
  // The description of an optional edge lies towards the lower end, on a level edge towards the right end. The
  // choice must not depend on the direction of the edge or on rounding.
  const towardsLower = ty - sy < -1e-6 || (Math.abs(ty - sy) <= 1e-6 && tx < sx) ? -1 : 1;
  let along = (reserveMiddle ? middle + towardsLower * (extent + LABEL_MARGIN) : middle) + shift;
  along = Math.min(length - endClip - extent - 1, Math.max(startClip + extent + 1, along));
  if (reserveMiddle && towardsLower * (along - middle) < extent + LABEL_MARGIN)
    along = middle + towardsLower * (extent + LABEL_MARGIN);
  return withCurve(sx + unitX * along, sy + unitY * along, along / length);
}

/**
 * Area that an edge description occupies around its center, including some room around the text.
 */
export function edgeLabelBounds(label: string, center: { x: number; y: number }): Bounds {
  const halfWidth = label.length * LABEL_CHAR_WIDTH / 2 + LABEL_BOX_PADDING;
  return {left: center.x - halfWidth, right: center.x + halfWidth, top: center.y - LABEL_BOX_HALF_HEIGHT, bottom: center.y + LABEL_BOX_HALF_HEIGHT};
}

export function graphBounds(nodes: LayoutNode[], links: LayoutLink[] = []): Bounds {
  const boxes = nodes.map(nodeBounds);
  for (const link of links) {
    if (!isSelfLink(link)) {
      if (link.parallelOffset !== undefined && typeof link.source !== 'string' && typeof link.target !== 'string') {
        const sx = link.source.x ?? 0, sy = link.source.y ?? 0;
        const tx = link.target.x ?? 0, ty = link.target.y ?? 0;
        const length = Math.hypot(tx - sx, ty - sy) || 1;
        const cx = (sx + tx) / 2 - (ty - sy) / length * 2 * link.parallelOffset;
        const cy = (sy + ty) / 2 + (tx - sx) / length * 2 * link.parallelOffset;
        boxes.push({left: cx, right: cx, top: cy, bottom: cy});
        if (link.label)
          boxes.push(edgeLabelBounds(link.label, edgeLabelCenter(link, link.source, link.target)));
      }
      continue;
    }
    const node = typeof link.source === 'string' ? nodes.find(candidate => candidate.id === link.source) : link.source;
    if (node)
      boxes.push(selfLoopShape(node, links, link.label, link.parallelOffset).bounds);
  }
  return {
    left: Math.min(...boxes.map(box => box.left)),
    top: Math.min(...boxes.map(box => box.top)),
    right: Math.max(...boxes.map(box => box.right)),
    bottom: Math.max(...boxes.map(box => box.bottom))
  };
}

export function toLayout(graph: DfmGraph): { nodes: LayoutNode[]; links: LayoutLink[] } {
  return {
    nodes: graph.nodes.map(node => ({...node})),
    links: graph.edges.map((edge: DfmEdge) => ({...edge}))
  };
}

const ROOT_GAP = 60;
const MAX_GAP = 420;
const NODE_SPACING = 16;
// widest fan of children in front of a node; keeps the edges of a fan from running along their neighbours
const MAX_FAN = 150 * Math.PI / 180;
const MAX_EXTRA_ROOM = 192;
const REPAIR_PASSES = 80;
// length of a lens of parallel edges relative to the bulge of its outermost line
const PARALLEL_LENGTH_RATIO = 3;
const MIN_LENS_SPACING = 36;

interface TreeEdge {
  source: string;
  target: string;
  connectionType: string;
  optional: boolean;
  label?: string | null;
  parallelOffset?: number;
  // the link that the layout result (the shift of the description) is written to
  link: LayoutLink;
}

function expand(bounds: Bounds, padding: number): Bounds {
  return {left: bounds.left - padding, top: bounds.top - padding, right: bounds.right + padding, bottom: bounds.bottom + padding};
}

function intersects(first: Bounds, second: Bounds): boolean {
  return first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top;
}

function segmentCrossesBox(x1: number, y1: number, x2: number, y2: number, box: Bounds): boolean {
  const deltaX = x2 - x1;
  const deltaY = y2 - y1;
  let minimum = 0;
  let maximum = 1;
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-9)
      return q >= 0;
    const ratio = q / p;
    if (p < 0) {
      if (ratio > maximum)
        return false;
      minimum = Math.max(minimum, ratio);
    } else {
      if (ratio < minimum)
        return false;
      maximum = Math.min(maximum, ratio);
    }
    return true;
  };
  return clip(-deltaX, x1 - box.left) && clip(deltaX, box.right - x1) && clip(-deltaY, y1 - box.top) && clip(deltaY, box.bottom - y1)
    && maximum > minimum;
}

function edgeCrossesBox(source: LayoutNode, target: LayoutNode, offset: number | undefined, box: Bounds): boolean {
  const sx = source.x ?? 0, sy = source.y ?? 0, tx = target.x ?? 0, ty = target.y ?? 0;
  if (offset === undefined)
    return segmentCrossesBox(sx, sy, tx, ty, box);
  const length = Math.hypot(tx - sx, ty - sy) || 1;
  const px = -(ty - sy) / length, py = (tx - sx) / length;
  let x = sx, y = sy;
  for (let i = 1; i <= 24; i++) {
    const t = i / 24, bend = 4 * t * (1 - t) * offset;
    const nextX = sx + (tx - sx) * t + px * bend, nextY = sy + (ty - sy) * t + py * bend;
    if (segmentCrossesBox(x, y, nextX, nextY, box))
      return true;
    x = nextX;
    y = nextY;
  }
  return false;
}

interface Point {
  x: number;
  y: number;
}

// the line of an edge as points; parallel edges are curved
function edgePoints(source: LayoutNode, target: LayoutNode, offset: number | undefined): Point[] {
  const sx = source.x ?? 0, sy = source.y ?? 0, tx = target.x ?? 0, ty = target.y ?? 0;
  if (!offset)
    return [{x: sx, y: sy}, {x: tx, y: ty}];
  const length = Math.hypot(tx - sx, ty - sy) || 1;
  const px = -(ty - sy) / length, py = (tx - sx) / length;
  return Array.from({length: 25}, (_, index) => {
    const t = index / 24, bend = 4 * t * (1 - t) * offset;
    return {x: sx + (tx - sx) * t + px * bend, y: sy + (ty - sy) * t + py * bend};
  });
}

// whether two edges cross where it can be seen; nodes are drawn above the edges that end at them
function edgesCross(first: Point[], second: Point[], ends: LayoutNode[]): boolean {
  for (let i = 1; i < first.length; i++) {
    const ax = first[i - 1].x, ay = first[i - 1].y;
    const rx = first[i].x - ax, ry = first[i].y - ay;
    for (let j = 1; j < second.length; j++) {
      const bx = second[j - 1].x, by = second[j - 1].y;
      const sx = second[j].x - bx, sy = second[j].y - by;
      const denominator = rx * sy - ry * sx;
      if (Math.abs(denominator) < 1e-9)
        continue;
      const t = ((bx - ax) * sy - (by - ay) * sx) / denominator;
      const u = ((bx - ax) * ry - (by - ay) * rx) / denominator;
      if (t < 0 || t > 1 || u < 0 || u > 1)
        continue;
      const x = ax + t * rx, y = ay + t * ry;
      const hidden = ends.some(node => {
        const deltaX = x - (node.x ?? 0), deltaY = y - (node.y ?? 0);
        const distance = Math.hypot(deltaX, deltaY);
        return distance < 1e-6 || distance <= borderDistance(node, deltaX / distance, deltaY / distance) + 2;
      });
      if (!hidden)
        return true;
    }
  }
  return false;
}

/**
 * Clears the edges between separate trees.
 * <p>
 * Trees are laid out one by one, so nothing has checked the edges that connect two of them, e.g. when dimensions
 * without a fact refer to the same hierarchy. Where such an edge runs into something, one of its trees is moved as a
 * whole to a free place near the other end. All other trees keep their position. Only used for models without a fact.
 */
function clearConnectionsBetweenTrees(trees: LayoutNode[][], edges: TreeEdge[], links: LayoutLink[],
                                      shiftOf: (edge: TreeEdge) => number): void {
  const byId = new Map(trees.flat().map(node => [node.id, node]));
  const treeOf = new Map(trees.flatMap((members, index) => members.map(node => [node.id, index] as const)));
  const lines = edges.map(edge => ({
    edge,
    source: byId.get(edge.source)!,
    target: byId.get(edge.target)!,
    from: treeOf.get(edge.source)!,
    to: treeOf.get(edge.target)!
  }));
  type Line = (typeof lines)[number];
  const connections = lines.filter(line => line.from !== line.to);
  if (connections.length === 0)
    return;

  const touches = (line: Line, tree: number) => line.from === tree || line.to === tree;
  const isInside = (line: Line, tree: number) => line.from === tree && line.to === tree;
  const loops = links.filter(link => isSelfLink(link));
  const crosses = ({source, target, edge}: Line, box: Bounds) => edgeCrossesBox(source, target, edge.parallelOffset, box);

  // Counts what a tree and its connections collide with; the inside of a single tree is already laid out.
  const conflictsOf = (tree: number, limit = Infinity, padding = 4) => {
    let conflicts = 0;
    const nodes = [...byId.values()].map(node => ({node, tree: treeOf.get(node.id)!, box: nodeBounds(node, padding)}));
    const others = nodes.filter(item => item.tree !== tree);
    for (const own of nodes.filter(item => item.tree === tree)) {
      conflicts += others.filter(other => intersects(own.box, other.box)).length;
      if (conflicts > limit)
        return conflicts;
    }
    const shapes = lines.map(line => ({
      line,
      points: edgePoints(line.source, line.target, line.edge.parallelOffset),
      label: line.edge.label
        ? edgeLabelBounds(line.edge.label, edgeLabelCenter(line.edge, line.source, line.target, shiftOf(line.edge)))
        : undefined
    }));
    for (const {line, label} of shapes) {
      for (const item of nodes) {
        if ((!touches(line, tree) && item.tree !== tree) || isInside(line, item.tree))
          continue;
        if (item.node !== line.source && item.node !== line.target && crosses(line, item.box))
          conflicts++;
        if (label && intersects(label, item.box))
          conflicts++;
      }
      if (conflicts > limit)
        return conflicts;
    }
    for (let i = 0; i < shapes.length; i++) {
      const first = shapes[i];
      for (const second of shapes.slice(i + 1)) {
        if (!touches(first.line, tree) && !touches(second.line, tree))
          continue;
        if (first.line.from === first.line.to && isInside(second.line, first.line.from))
          continue;
        if (first.label && crosses(second.line, first.label))
          conflicts++;
        if (second.label && crosses(first.line, second.label))
          conflicts++;
        if (first.label && second.label && intersects(first.label, second.label))
          conflicts++;
        if (first.line.source === second.line.source && first.line.target === second.line.target)
          continue;
        if (edgesCross(first.points, second.points, [first.line.source, first.line.target, second.line.source, second.line.target]))
          conflicts++;
      }
      if (conflicts > limit)
        return conflicts;
    }
    // the loop of a recursive hierarchy turns away from the edges of its level, also from those to other trees
    for (const loop of loops) {
      const node = loop.source as LayoutNode;
      const home = treeOf.get(node.id)!;
      const isConnected = connections.some(line => touches(line, tree) && (line.source === node || line.target === node));
      const area = selfLoopShape(node, links, loop.label, loop.parallelOffset).bounds;
      for (const item of nodes) {
        if (item.node === node || (!isConnected && (item.tree === home || (item.tree !== tree && home !== tree))))
          continue;
        if (intersects(area, item.box))
          conflicts++;
      }
      for (const {line, label} of shapes) {
        if (!isConnected && (isInside(line, home) || (home !== tree && !touches(line, tree))))
          continue;
        if (line.source !== node && line.target !== node && crosses(line, area))
          conflicts++;
        if (label && intersects(area, label))
          conflicts++;
      }
    }
    return conflicts;
  };

  // Short connections are better, as are those that leave a node away from its other edges and its name.
  const costOf = (tree: number) => connections.filter(line => touches(line, tree)).reduce((sum, line) => {
    const {source, target} = line;
    let cost = sum + Math.hypot(target.x! - source.x!, target.y! - source.y!);
    for (const [node, other] of [[source, target], [target, source]]) {
      const direction = Math.atan2(other.y! - node.y!, other.x! - node.x!);
      const clearance = Math.min(Math.PI / 2, ...lines
        .filter(neighbour => neighbour !== line && (neighbour.source === node || neighbour.target === node))
        .map(neighbour => {
          const end = neighbour.source === node ? neighbour.target : neighbour.source;
          const between = Math.atan2(end.y! - node.y!, end.x! - node.x!) - direction;
          return Math.abs(Math.atan2(Math.sin(between), Math.cos(between)));
        }));
      cost += (Math.PI / 2 - clearance) * 60;
      const halfName = node.label.length * LABEL_CHAR_WIDTH / 2 + 2;
      const name = {...nodeBounds(node), left: node.x! - halfName, top: node.y! + LEVEL_RADIUS, right: node.x! + halfName};
      if (isCircleNode(node) && segmentCrossesBox(node.x!, node.y!, other.x!, other.y!, name))
        cost += 60;
    }
    return cost;
  }, 0);

  const move = (tree: number, x: number, y: number) => trees[tree].forEach(node => {
    node.x = node.x! + x;
    node.y = node.y! + y;
  });

  // the smaller trees move, the larger ones stay
  const order = trees.map((_, index) => index)
    .filter(tree => connections.some(line => touches(line, tree)))
    .sort((first, second) => trees[first].length - trees[second].length || second - first);
  for (let round = 0; round < 3; round++) {
    let changed = false;
    for (const tree of order) {
      // a tree only moves when something is really hit, not when it is merely close
      if (conflictsOf(tree, 0, 0) === 0)
        continue;
      const current = conflictsOf(tree);
      const anchor = trees[tree][0];
      let best = {conflicts: current, cost: Infinity, x: anchor.x!, y: anchor.y!};
      for (const {edge, source, target, from} of connections.filter(line => touches(line, tree))) {
        const [inner, outer] = from === tree ? [source, target] : [target, source];
        const shortest = Math.max(LEVEL_GAP, (edge.label?.length ?? 0) * LABEL_CHAR_WIDTH + 40,
          PARALLEL_LENGTH_RATIO * Math.abs(edge.parallelOffset ?? 0));
        for (let length = shortest; length <= Math.max(shortest, MAX_GAP); length += 30) {
          for (let degrees = -90; degrees < 270; degrees += 15) {
            const direction = degrees * Math.PI / 180;
            move(tree, outer.x! + Math.cos(direction) * length - inner.x!, outer.y! + Math.sin(direction) * length - inner.y!);
            const cost = costOf(tree);
            if (best.conflicts === 0 && cost >= best.cost - 1e-6)
              continue;
            const conflicts = conflictsOf(tree, best.conflicts);
            if (conflicts < best.conflicts || (conflicts === best.conflicts && conflicts < current && cost < best.cost - 1e-6))
              best = {conflicts, cost, x: anchor.x!, y: anchor.y!};
          }
        }
      }
      move(tree, best.x - anchor.x!, best.y - anchor.y!);
      changed ||= best.conflicts < current;
    }
    if (!changed)
      break;
  }
}
/**
 * Places every tree around its root (a fact, or the head of a dimension without a fact).
 * <p>
 * Each child of the root gets its own sector, so the dimensions of a fact surround it. Inside a sector every node
 * gets the angular width that its subtree needs at its own distance from the root, and children are centered in
 * front of their parent. Subtrees therefore stay together and cannot run into each other. The length of an edge is
 * decided per edge: it starts with a default and grows only where a description, a wide name, a recursive hierarchy
 * or a broad fan needs more room. The layout is then checked and the responsible edges are lengthened until nothing
 * overlaps; there is no simulation, so the same model always yields the same picture. Descriptions that only meet
 * another edge slide along their own edge instead; the result is stored in {@code labelShift} of the link.
 * <p>
 * A fact with a single dimension is placed like a level of that dimension, whose head is the center instead.
 * Parallel connections form a lens whose spread is stored in {@code parallelOffset} of the links.
 *
 * @param nodes The nodes to position.
 * @param links All links with resolved ends, including the self-loops of recursive hierarchies.
 */
export function placeTrees(nodes: LayoutNode[], links: LayoutLink[]): void {
  const byId = new Map(nodes.map(node => [node.id, node]));
  // self-loops (recursive hierarchies) are not part of the tree structure
  const plainEdges: TreeEdge[] = links
    .filter(link => !isSelfLink(link))
    .map(link => ({...link, source: endId(link.source), target: endId(link.target), link}))
    .filter(edge => byId.has(edge.source) && byId.has(edge.target));
  // A fact with a single dimension would have the whole dimension on one side. The head of that dimension is the
  // center of the picture instead and the fact is placed like one of its levels; for the layout the connections of
  // the fact are turned around.
  const turned = new Set<TreeEdge>();
  const centers = new Set<string>();
  for (const fact of nodes.filter(node => node.type === 'FACT')) {
    const connections = plainEdges.filter(edge => edge.source === fact.id || edge.target === fact.id);
    const heads = new Set(connections.map(edge => edge.target));
    const head = heads.size === 1 ? byId.get([...heads][0])! : undefined;
    if (!head || head.type === 'FACT' || connections.some(edge => edge.source !== fact.id)
      || plainEdges.some(edge => edge.target === head.id && edge.source !== fact.id)
      || !plainEdges.some(edge => edge.source === head.id))
      continue;
    centers.add(head.id);
    for (const edge of connections) {
      edge.source = head.id;
      edge.target = fact.id;
      if (edge.parallelOffset !== undefined)
        edge.parallelOffset = -edge.parallelOffset;
      turned.add(edge);
    }
  }
  const edges = plainEdges;
  const loops = links.filter(link => isSelfLink(link) && byId.has(endId(link.source)));
  const loopsAt = new Map<string, LayoutLink[]>();
  loops.forEach(loop => loopsAt.set(endId(loop.source), [...(loopsAt.get(endId(loop.source)) ?? []), loop]));
  const outgoing = new Map<string, TreeEdge[]>();
  const incoming = new Map<string, TreeEdge[]>();
  edges.forEach(edge => {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
  });
  // descriptions that the layout moved along their edge, see edgeLabelCenter
  const labelShifts = new Map<TreeEdge, number>();
  const shiftOf = (edge: TreeEdge) => labelShifts.get(edge) ?? 0;
  // parallel edges between the same two nodes are drawn as a lens; how far its outermost line bulges
  const bulgeOf = (edge: TreeEdge) => edge.parallelOffset === undefined ? 0 : Math.max(0, ...edges
    .filter(other => other.source === edge.source && other.target === edge.target)
    .map(other => Math.abs(other.parallelOffset ?? 0)));
  // The lines of a lens lie as far apart as their descriptions need: side by side the descriptions need their
  // width, above each other only their height. Returns whether a lens changed.
  const spreadLenses = (lensEdges: TreeEdge[]) => {
    let moved = false;
    const done = new Set<TreeEdge>();
    for (const edge of lensEdges) {
      if (edge.parallelOffset === undefined || done.has(edge))
        continue;
      const group = lensEdges.filter(other => other.source === edge.source && other.target === edge.target);
      group.forEach(other => done.add(other));
      const source = byId.get(edge.source)!;
      const target = byId.get(edge.target)!;
      const textWidth = Math.max(0, ...group.map(other => (other.label?.length ?? 0) * LABEL_CHAR_WIDTH));
      const direction = source.x === undefined || target.x === undefined
        ? Math.PI / 2
        : Math.atan2((target.y ?? 0) - (source.y ?? 0), target.x - source.x);
      const spacing = Math.max(MIN_LENS_SPACING,
        textWidth * Math.abs(Math.sin(direction)) + 2 * LABEL_HALF_HEIGHT * Math.abs(Math.cos(direction)) + 16);
      const side = turned.has(edge) ? -1 : 1;
      group.forEach((other, index) => {
        const offset = side * (index - (group.length - 1) / 2) * spacing;
        if (Math.abs(offset - (other.parallelOffset ?? 0)) > 0.5)
          moved = true;
        other.parallelOffset = offset;
        other.link.parallelOffset = side * offset;
      });
    }
    return moved;
  };

  // longest path from a root; a node always lies further out than all of its parents
  const levelOf = new Map<string, number>(nodes.map(node => [node.id, 0]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const edge of edges) {
      const next = (levelOf.get(edge.source) ?? 0) + 1;
      if (next > (levelOf.get(edge.target) ?? 0)) {
        levelOf.set(edge.target, next);
        changed = true;
      }
    }
    if (!changed)
      break;
  }
  const level = (nodeId: string) => levelOf.get(nodeId) ?? 0;

  // The tree decides the order of the nodes around the root. Nodes with several parents (e.g. a year reached from
  // month and calendar week) are added afterwards, see attachMerge.
  const treeParent = new Map<string, string>();
  const treeChildren = new Map<string, string[]>();
  const reached = new Set<string>();
  const roots: LayoutNode[] = [];
  const kidsOf = (nodeId: string) => treeChildren.get(nodeId) ?? [];
  const isMerge = (nodeId: string) => byId.get(nodeId)!.type !== 'FACT'
    && new Set((incoming.get(nodeId) ?? []).map(edge => edge.source)).size > 1;
  const attach = (parent: string, child: string) => {
    treeParent.set(child, parent);
    treeChildren.set(parent, [...kidsOf(parent), child]);
  };
  const grow = (start: string) => {
    reached.add(start);
    const queue = [start];
    for (let index = 0; index < queue.length; index++) {
      for (const edge of outgoing.get(queue[index]) ?? []) {
        if (reached.has(edge.target) || isMerge(edge.target))
          continue;
        reached.add(edge.target);
        attach(queue[index], edge.target);
        queue.push(edge.target);
      }
    }
  };
  // the node itself, its tree parent, ... up to the root
  const pathToRoot = (nodeId: string) => {
    const path = [nodeId];
    while (treeParent.has(path[path.length - 1]) && path.length <= nodes.length)
      path.push(treeParent.get(path[path.length - 1])!);
    return path;
  };
  const moveToEdge = (nodeId: string, toEnd: boolean) => {
    const parent = treeParent.get(nodeId);
    if (!parent)
      return;
    const others = kidsOf(parent).filter(kid => kid !== nodeId);
    treeChildren.set(parent, toEnd ? [...others, nodeId] : [nodeId, ...others]);
  };

  // A node with several parents is placed between the branches of its parents: it becomes a child of their lowest
  // common ancestor in the order around the root, while its distance still follows its real parents. The parents are
  // turned towards it, so the additional edges stay short and do not cross their branches.
  // neighbouring children that belong together because their branches meet in a common level
  const joined = new Set<string>();
  const attachMerge = (merge: string) => {
    const parents = [...new Set((incoming.get(merge) ?? []).map(edge => edge.source))].filter(parent => reached.has(parent));
    reached.add(merge);
    const paths = parents.map(pathToRoot);
    const anchor = paths[0].find(candidate => paths.every(path => path.includes(candidate)));
    if (parents.length === 1 || !anchor) {
      attach(parents[0], merge);
      grow(merge);
      return;
    }

    const branchOf = (path: string[]) => {
      const index = path.indexOf(anchor);
      return index > 0 ? path[index - 1] : null;
    };
    const anchorKids = kidsOf(anchor);
    const branches = [...new Set(paths.map(branchOf).filter((branch): branch is string => branch !== null))]
      .sort((first, second) => anchorKids.indexOf(first) - anchorKids.indexOf(second));
    const firstIndex = anchorKids.indexOf(branches[0]);
    const before = anchorKids.filter((kid, index) => index < firstIndex && !branches.includes(kid));
    const after = anchorKids.filter((kid, index) => index > firstIndex && !branches.includes(kid));

    // with an odd number of sibling branches the node continues the middle branch, otherwise it sits in the gap
    // between the two halves
    const continuesMiddle = !parents.includes(anchor) && branches.length % 2 === 1;
    const split = continuesMiddle ? (branches.length - 1) / 2 : Math.ceil(branches.length / 2);
    const parentIn = (branch: string) => parents[paths.findIndex(path => branchOf(path) === branch)];
    if (continuesMiddle) {
      // The edges from the other branches pass the middle branch on both sides, so the branch that has the least
      // beside the common level is the one in the middle.
      const weight = (nodeId: string): number => kidsOf(nodeId).reduce((sum, kid) => sum + 1 + weight(kid), 0);
      const middle = branches.reduce((best, branch) =>
        weight(parentIn(branch)) < weight(parentIn(best)) ? branch : best, branches[split]);
      const others = branches.filter(branch => branch !== middle);
      branches.splice(0, branches.length, ...others.slice(0, split), middle, ...others.slice(split));
    }
    const middleParent = continuesMiddle ? parentIn(branches[split]) : null;
    const cluster = continuesMiddle ? branches : [...branches.slice(0, split), merge, ...branches.slice(split)];
    cluster.slice(1).forEach((kid, index) => {
      joined.add(`${cluster[index]}|${kid}`);
      joined.add(`${kid}|${cluster[index]}`);
    });
    if (continuesMiddle) {
      treeChildren.set(anchor, [...before, ...branches, ...after]);
    } else {
      treeParent.set(merge, anchor);
      treeChildren.set(anchor, [...before, ...branches.slice(0, split), merge, ...branches.slice(split), ...after]);
    }
    parents.forEach((parent, index) => {
      const branch = branchOf(paths[index]);
      if (!branch)
        return;
      const position = branches.indexOf(branch);
      if (continuesMiddle && position === split)
        return;
      for (let node = parent; node !== branch && treeParent.has(node); node = treeParent.get(node)!)
        moveToEdge(node, position < split);
    });
    if (middleParent) {
      // the common level lies in the middle of the other children of its branch
      const siblings = kidsOf(middleParent);
      const half = Math.ceil(siblings.length / 2);
      treeParent.set(merge, middleParent);
      treeChildren.set(middleParent, [...siblings.slice(0, half), merge, ...siblings.slice(half)]);
    }
    grow(merge);
  };

  const placedAsLevel = new Set([...turned].map(edge => edge.target));
  nodes.filter(node => node.type === 'FACT' && !placedAsLevel.has(node.id)).forEach(node => {
    roots.push(node);
    grow(node.id);
  });
  nodes.forEach(node => {
    if (reached.has(node.id) || (incoming.get(node.id)?.length ?? 0) > 0)
      return;
    roots.push(node);
    grow(node.id);
  });
  const merges = nodes.filter(node => isMerge(node.id)).sort((first, second) => level(first.id) - level(second.id));
  for (let guard = 0; guard <= nodes.length; guard++) {
    const merge = merges.find(node => !reached.has(node.id)
      && (incoming.get(node.id) ?? []).some(edge => reached.has(edge.source)));
    if (merge) {
      attachMerge(merge.id);
      continue;
    }
    // only reachable through a cycle
    const rest = nodes.find(node => !reached.has(node.id));
    if (!rest)
      break;
    roots.push(rest);
    grow(rest.id);
  }

  // a fact that is placed like a level comes first, see the direction of the first child of a root
  for (const fact of placedAsLevel) {
    const head = treeParent.get(fact);
    if (head)
      treeChildren.set(head, [fact, ...kidsOf(head).filter(kid => kid !== fact)]);
  }

  const trees = roots.map(root => {
    const members: LayoutNode[] = [];
    const collect = (nodeId: string) => {
      members.push(byId.get(nodeId)!);
      kidsOf(nodeId).forEach(collect);
    };
    collect(root.id);
    const inTree = new Set(members.map(node => node.id));
    const byLevel = [...members].sort((first, second) => level(first.id) - level(second.id));
    const treeEdges = edges.filter(edge => inTree.has(edge.source) && inTree.has(edge.target));
    const treeLoops = loops.filter(loop => inTree.has(endId(loop.source)));

    const gaps = new Map<string, number>();
    const minimumLengths = new Map<TreeEdge, number>();
    // room to the sides that a description asked for because something else was in its way, per edge
    const extraRoom = new Map<TreeEdge, number>();
    const radius = new Map<string, number>();
    const angle = new Map<string, number>();
    const width = new Map<string, number>();
    // room to the sides that the loop of a recursive hierarchy asked for, per level
    const loopRoom = new Map<string, number>();
    // all edges leaving a node share one length, so its children form an arc; single edges may be longer
    const gapOf = (source: string) => gaps.get(source) ?? (source === root.id && !centers.has(source) ? ROOT_GAP : LEVEL_GAP);
    // a lens of parallel edges must be long enough that its lines do not leave the node sideways
    const lengthOf = (edge: TreeEdge) => Math.max(gapOf(edge.source), minimumLengths.get(edge) ?? 0,
      PARALLEL_LENGTH_RATIO * bulgeOf(edge));
    // gap in the middle of the children of a level with a recursive hierarchy, so that its loop fits between them
    const loopGaps = new Map<string, number>();
    const loopWindowOf = (nodeId: string) => {
      const gap = loopGaps.get(nodeId) ?? 0;
      const kids = kidsOf(nodeId);
      if (gap === 0 || kids.length === 0)
        return 0;
      return gap / (Math.min(...kids.map(kid => radius.get(kid) ?? 0)) || 1);
    };
    const fanOf = (nodeId: string) => kidsOf(nodeId).reduce((sum, kid) => sum + (width.get(kid) ?? 0), 0) + loopWindowOf(nodeId);

    let lensMoved = false;
    const place = () => {
      lensMoved = spreadLenses(treeEdges);
      for (const node of byLevel) {
        if (node === root) {
          radius.set(node.id, 0);
          continue;
        }
        // the root is a box, so its children start at its border in their direction
        const direction = angle.get(node.id) ?? Math.PI / 4;
        let distance = 0;
        const parentEdges = (incoming.get(node.id) ?? [])
          .filter(edge => inTree.has(edge.source) && level(edge.source) < level(node.id));
        const nearest = Math.min(...parentEdges.map(edge => radius.get(edge.source) ?? 0));
        for (const edge of parentEdges) {
          const start = edge.source === root.id
            ? borderDistance(root, Math.cos(direction), Math.sin(direction))
            : radius.get(edge.source) ?? 0;
          // A level with parents at different distances sits beside its outer parents instead of beyond them,
          // which keeps the edge from its inner parents short.
          const beside = edge.source === treeParent.get(node.id)
            ? 0
            : Math.min(LEVEL_GAP, (radius.get(edge.source) ?? 0) - nearest);
          distance = Math.max(distance, start + lengthOf(edge) - beside);
        }
        // a fact that is placed like a level is a box as well
        if (node.type === 'FACT')
          distance += borderDistance(node, Math.cos(direction), Math.sin(direction));
        radius.set(node.id, distance || (radius.get(treeParent.get(node.id) ?? '') ?? 0) + LEVEL_GAP);
      }

      // angular width of every subtree: its own room at its distance, or the widths of its children
      const measure = (nodeId: string): number => {
        const node = byId.get(nodeId)!;
        let own = 0;
        if (node !== root) {
          const box = nodeBounds({...node, x: 0, y: 0});
          const direction = angle.get(nodeId);
          let extent = direction === undefined
            ? box.right - box.left
            : (box.right - box.left) * Math.abs(Math.sin(direction)) + (box.bottom - box.top) * Math.abs(Math.cos(direction));
          // a recursive hierarchy needs room for its loop and role next to the level
          for (const loop of loopsAt.get(nodeId) ?? [])
            extent = Math.max(extent, 2 * SELF_LOOP_HALF_WIDTH + 2 * LABEL_MARGIN, (loop.label?.length ?? 0) * LABEL_CHAR_WIDTH + 2 * LABEL_MARGIN);
          // room that labels and loops asked for because something else was in their way
          const room = (incoming.get(nodeId) ?? []).reduce((sum, edge) => sum + (extraRoom.get(edge) ?? 0), 0)
            + (loopRoom.get(nodeId) ?? 0);
          own = 2 * Math.atan((extent + NODE_SPACING + room) / 2 / (radius.get(nodeId) || 1));
          // a description sits on the edge from the parent and must not reach into the neighbours
          const parent = treeParent.get(nodeId);
          const described = (incoming.get(nodeId) ?? []).find(edge => edge.source === parent && edge.label);
          if (parent && described) {
            const textWidth = described.label!.length * LABEL_CHAR_WIDTH + 6;
            const labelExtent = direction === undefined
              ? textWidth
              : textWidth * Math.abs(Math.sin(direction)) + 2 * LABEL_BOX_HALF_HEIGHT * Math.abs(Math.cos(direction));
            let distance = ((radius.get(parent) ?? 0) + (radius.get(nodeId) ?? 0)) / 2;
            if (node.x !== undefined) {
              const center = edgeLabelCenter(described, byId.get(parent)!, node, shiftOf(described));
              distance = Math.hypot(center.x, center.y);
            }
            own = Math.max(own, 2 * Math.atan((labelExtent + 10 + room) / 2 / (distance || 1)));
          }
          // the lines of a lens of parallel edges leave the parent to the sides and carry their descriptions there
          const lens = (incoming.get(nodeId) ?? []).filter(edge => edge.source === parent && edge.parallelOffset);
          if (parent && lens.length > 0) {
            const textWidth = Math.max(0, ...lens.map(edge => (edge.label?.length ?? 0) * LABEL_CHAR_WIDTH + 6));
            const labelExtent = direction === undefined
              ? textWidth
              : textWidth * Math.abs(Math.sin(direction)) + 2 * LABEL_BOX_HALF_HEIGHT * Math.abs(Math.cos(direction));
            const distance = ((radius.get(parent) ?? 0) + (radius.get(nodeId) ?? 0)) / 2;
            own = Math.max(own, 2 * Math.atan((2 * bulgeOf(lens[0]) + labelExtent + 10 + room) / 2 / (distance || 1)));
          }
        }
        const result = Math.max(own, kidsOf(nodeId).reduce((sum, kid) => sum + measure(kid), 0) + loopWindowOf(nodeId));
        width.set(nodeId, result);
        return result;
      };
      const total = measure(root.id);

      const assign = (nodeId: string, center: number) => {
        angle.set(nodeId, center);
        const kids = kidsOf(nodeId);
        let start = center - fanOf(nodeId) / 2;
        kids.forEach((kid, index) => {
          if (index === Math.ceil(kids.length / 2))
            start += loopWindowOf(nodeId);
          const kidWidth = width.get(kid) ?? 0;
          assign(kid, start + kidWidth / 2);
          start += kidWidth;
        });
      };
      // the room that is left around the root is shared equally between its children; branches that meet in a
      // common level stay next to each other
      const kids = kidsOf(root.id);
      const squeeze = total > 2 * Math.PI ? (2 * Math.PI) / total : 1;
      const loose = kids.map((kid, index) => !joined.has(`${kid}|${kids[(index + 1) % kids.length]}`));
      const slack = Math.max(0, 2 * Math.PI - total) / Math.max(1, loose.filter(Boolean).length);
      const before = (index: number) => loose[(index + kids.length - 1) % kids.length] ? slack / 2 : 0;
      const after = (index: number) => loose[index] ? slack / 2 : 0;
      // a fact that is placed like a level lies on the left; the first child lies exactly in that direction
      const first = centers.has(root.id) ? Math.PI : 0;
      let end = first;
      kids.forEach((kid, index) => {
        const sector = (width.get(kid) ?? 0) * squeeze;
        const center = index === 0 ? first : end + before(index) + sector / 2;
        assign(kid, center);
        end = center + sector / 2 + after(index);
      });

      for (const node of members) {
        const distance = radius.get(node.id) ?? 0;
        const direction = angle.get(node.id) ?? 0;
        node.x = Math.cos(direction) * distance;
        node.y = Math.sin(direction) * distance;
      }
      return total;
    };

    // finds what is still in the way and makes room for it; returns whether anything changed
    const repair = (total: number) => {
      const crowded = new Set<string>();
      const cramped = new Set<TreeEdge>();
      const blocked = new Set<TreeEdge>();
      let changed = false;
      if (total > 2 * Math.PI)
        crowded.add(root.id);
      for (const node of members) {
        if (node !== root && fanOf(node.id) > MAX_FAN)
          crowded.add(node.id);
      }

      const boxes = new Map(members.map(node => [node.id, nodeBounds(node, 3)]));
      members.forEach((first, index) => members.slice(index + 1).forEach(second => {
        if (!intersects(boxes.get(first.id)!, boxes.get(second.id)!))
          return;
        const outer = (radius.get(first.id) ?? 0) >= (radius.get(second.id) ?? 0) ? first : second;
        for (const edge of incoming.get(outer.id) ?? []) {
          if (inTree.has(edge.source))
            crowded.add(edge.source);
        }
      }));

      const labelBox = (edge: TreeEdge, shift: number) =>
        edgeLabelBounds(edge.label!, edgeLabelCenter(edge, byId.get(edge.source)!, byId.get(edge.target)!, shift));
      const labels = treeEdges.filter(edge => edge.label).map(edge => ({edge, box: labelBox(edge, shiftOf(edge))}));
      const crossing = (edge: TreeEdge, box: Bounds) => {
        const source = byId.get(edge.source)!;
        const target = byId.get(edge.target)!;
        return edgeCrossesBox(source, target, edge.parallelOffset, box);
      };
      // An edge that joins a level from another branch passes that branch. When something is in its way, both of
      // its ends move outwards, beyond what lies between the branches. Past the children of its own ends the edge
      // gets by when the joined level moves aside.
      const joins = (edge: TreeEdge) => treeParent.get(edge.target) !== edge.source;
      const detoured = new Set<TreeEdge>();
      const aside = new Set<TreeEdge>();
      const avoid = (edge: TreeEdge, obstacle: string) => {
        const path = pathToRoot(obstacle);
        if (path.includes(edge.source) || path.includes(edge.target))
          aside.add(edge);
        else
          detoured.add(edge);
      };
      const lineOf = (edge: TreeEdge) => edgePoints(byId.get(edge.source)!, byId.get(edge.target)!, edge.parallelOffset);
      const crossingEdges = (edge: TreeEdge) => {
        const line = lineOf(edge);
        return treeEdges.filter(other => (other.source !== edge.source || other.target !== edge.target)
          && edgesCross(line, lineOf(other), [edge.source, edge.target, other.source, other.target].map(nodeId => byId.get(nodeId)!)));
      };
      for (const edge of treeEdges) {
        const source = byId.get(edge.source)!;
        const target = byId.get(edge.target)!;
        const inTheWay = members.filter(node => node !== source && node !== target && crossing(edge, nodeBounds(node, 4)));
        if (joins(edge)) {
          inTheWay.forEach(node => avoid(edge, node.id));
          crossingEdges(edge).forEach(other => avoid(edge, other.target));
        } else if (inTheWay.length > 0)
          crowded.add(edge.source);
        // an edge starts and ends below the names of its own nodes, but most of it must be clear of them
        const middleX = ((source.x ?? 0) + (target.x ?? 0)) / 2;
        const middleY = ((source.y ?? 0) + (target.y ?? 0)) / 2;
        if (target.type !== 'FACT' && (segmentCrossesBox(middleX, middleY, target.x ?? 0, target.y ?? 0, nodeBounds(source))
          || segmentCrossesBox(source.x ?? 0, source.y ?? 0, middleX, middleY, nodeBounds(target))))
          crowded.add(edge.source);
        for (const label of labels) {
          if (label.edge !== edge && crossing(edge, label.box))
            blocked.add(label.edge);
        }
      }
      // The two lines of a double edge leave a level side by side and meet the lines of a neighbouring edge right
      // there. With a small angle between the two edges that crossing would lie outside the level.
      treeEdges.forEach((first, index) => treeEdges.slice(index + 1).forEach(second => {
        if (first.source === second.source && first.target === second.target)
          return;
        const shared = [first.source, first.target].find(nodeId => nodeId === second.source || nodeId === second.target);
        const offset = (first.connectionType === 'MULTIPLE' ? 2.5 : 0) + (second.connectionType === 'MULTIPLE' ? 2.5 : 0);
        if (!shared || offset === 0 || !isCircleNode(byId.get(shared)!))
          return;
        const from = byId.get(shared)!;
        const direction = (edge: TreeEdge) => {
          const to = byId.get(edge.source === shared ? edge.target : edge.source)!;
          return Math.atan2((to.y ?? 0) - (from.y ?? 0), (to.x ?? 0) - (from.x ?? 0));
        };
        const between = direction(first) - direction(second);
        if (Math.cos(between) > 0 && offset > LEVEL_RADIUS * Math.abs(Math.sin(between))) {
          blocked.add(first);
          blocked.add(second);
        }
      }));
      // the outer lines of a lens of parallel edges need room to the sides, where they would cross other edges
      const squeezed = new Set<TreeEdge>();
      for (const edge of treeEdges) {
        if (edge.parallelOffset && crossingEdges(edge).length > 0)
          squeezed.add(edge);
      }
      labels.forEach((label, index) => {
        for (const node of members) {
          if (!intersects(label.box, nodeBounds(node, 1)))
            continue;
          if (node.id === label.edge.source || node.id === label.edge.target)
            cramped.add(label.edge);
          else
            blocked.add(label.edge);
        }
        for (const other of labels.slice(index + 1)) {
          if (!intersects(label.box, other.box))
            continue;
          blocked.add(label.edge);
          blocked.add(other.edge);
        }
      });

      // A recursive hierarchy must keep its loop and role clear of everything else. The loop points away from the
      // edges of its level, so the level needs room to the sides and some distance from its parent. If the children
      // fan out upwards, the role would lie on their edges, so a gap is left between them for the loop.
      for (const loop of treeLoops) {
        const node = loop.source as LayoutNode;
        const shape = selfLoopShape(node, links, loop.label, loop.parallelOffset);
        if (loop.label && kidsOf(node.id).length > 0) {
          const role = edgeLabelBounds(loop.label, {x: shape.labelX, y: shape.labelY});
          if (treeEdges.some(edge => (edge.source === node.id || edge.target === node.id) && crossing(edge, role))
            && (loopGaps.get(node.id) ?? 0) < MAX_EXTRA_ROOM) {
            loopGaps.set(node.id, (loopGaps.get(node.id) ?? 0) + 16);
            changed = true;
          }
        }
        const area = expand(shape.bounds, 2);
        const inTheWay = members.some(other => other !== node && intersects(area, nodeBounds(other)))
          || labels.some(label => intersects(area, label.box))
          || treeEdges.some(edge => edge.source !== node.id && edge.target !== node.id && crossing(edge, area))
          || treeLoops.some(other => other.source !== node && intersects(area, selfLoopShape(other.source as LayoutNode,
            links, other.label, other.parallelOffset).bounds));
        if (!inTheWay)
          continue;
        if ((loopRoom.get(node.id) ?? 0) < MAX_EXTRA_ROOM) {
          loopRoom.set(node.id, (loopRoom.get(node.id) ?? 0) + 16);
          changed = true;
        }
        for (const edge of incoming.get(node.id) ?? []) {
          if (inTree.has(edge.source))
            cramped.add(edge);
        }
        if (kidsOf(node.id).length > 0)
          crowded.add(node.id);
      }

      // A description that only meets something else (e.g. an edge that joins a node from another branch) first
      // slides along its edge to a free place. Otherwise a longer edge always helps against its own ends, and it lets
      // a description that had to move beside its edge return onto it. A description on its edge gets more room to
      // the sides as a last resort; that may not help, so it is limited.
      const isFree = (edge: TreeEdge, box: Bounds) =>
        !treeEdges.some(other => other !== edge && crossing(other, box))
        && !members.some(node => intersects(box, nodeBounds(node, 1)))
        && !labels.some(label => label.edge !== edge && intersects(box, label.box))
        && !treeLoops.some(loop => intersects(box, selfLoopShape(loop.source as LayoutNode, links, loop.label,
          loop.parallelOffset).bounds));
      const slide = (edge: TreeEdge) => {
        const current = labelBox(edge, shiftOf(edge));
        const source = byId.get(edge.source)!;
        const target = byId.get(edge.target)!;
        const length = Math.hypot((target.x ?? 0) - (source.x ?? 0), (target.y ?? 0) - (source.y ?? 0));
        for (let distance = 12; distance <= length; distance += 12) {
          for (const shift of [distance, -distance]) {
            const box = labelBox(edge, shift);
            if (Math.abs(box.left - current.left) < 0.5 && Math.abs(box.top - current.top) < 0.5)
              continue;
            if (isFree(edge, box)) {
              labelShifts.set(edge, shift);
              return true;
            }
          }
        }
        return false;
      };
      for (const edge of blocked) {
        if (cramped.has(edge))
          continue;
        const source = byId.get(edge.source)!;
        const target = byId.get(edge.target)!;
        const center = edgeLabelCenter(edge, source, target, shiftOf(edge));
        const deltaX = (target.x ?? 0) - (source.x ?? 0);
        const deltaY = (target.y ?? 0) - (source.y ?? 0);
        const length = Math.hypot(deltaX, deltaY) || 1;
        // the description of a curved edge lies on the curve
        const fraction = ((center.x - (source.x ?? 0)) * deltaX + (center.y - (source.y ?? 0)) * deltaY) / length ** 2;
        const curve = (edge.parallelOffset ?? 0) * 4 * fraction * (1 - fraction);
        const besideEdge = Math.abs(((center.y - (source.y ?? 0)) * deltaX - (center.x - (source.x ?? 0)) * deltaY)
          / length - curve) > 1;
        if (besideEdge)
          cramped.add(edge);
        else if (edge.parallelOffset)
          squeezed.add(edge);
        else if (edge.label && slide(edge))
          changed = true;
        else if ((extraRoom.get(edge) ?? 0) < MAX_EXTRA_ROOM) {
          extraRoom.set(edge, (extraRoom.get(edge) ?? 0) + 16);
          changed = true;
        }
      }

      for (const edge of aside) {
        if ((extraRoom.get(edge) ?? 0) < MAX_EXTRA_ROOM)
          squeezed.add(edge);
        else
          crowded.add(edge.source);
      }
      for (const edge of squeezed) {
        if ((extraRoom.get(edge) ?? 0) >= MAX_EXTRA_ROOM)
          continue;
        extraRoom.set(edge, (extraRoom.get(edge) ?? 0) + 16);
        changed = true;
      }
      for (const edge of detoured) {
        cramped.add(edge);
        for (const other of incoming.get(edge.source) ?? []) {
          if (other.source === treeParent.get(edge.source))
            cramped.add(other);
        }
      }
      for (const source of crowded) {
        const current = gapOf(source);
        if (current >= MAX_GAP)
          continue;
        gaps.set(source, Math.min(MAX_GAP, current * 1.12 + 6));
        changed = true;
      }
      for (const edge of cramped) {
        const current = lengthOf(edge);
        if (current >= MAX_GAP)
          continue;
        minimumLengths.set(edge, Math.min(MAX_GAP, current + 14));
        changed = true;
      }
      return changed;
    };

    // the first passes only settle the directions, which the distances from the root box depend on
    for (let pass = 0; pass < REPAIR_PASSES; pass++) {
      const total = place();
      if (!repair(total) && !lensMoved && pass >= 2)
        break;
    }
    const loopBounds = treeLoops.map(loop => selfLoopShape(loop.source as LayoutNode, links, loop.label,
      loop.parallelOffset).bounds);
    return {members, loopBounds};
  });
  // the connections of a fact that were turned around for the layout are measured from their other end
  edges.forEach(edge => edge.link.labelShift = turned.has(edge) ? -shiftOf(edge) : shiftOf(edge));

  // several trees are arranged in a grid that roughly matches the aspect ratio of the canvas
  const boxes = trees.map(({members, loopBounds}) => ({
    left: Math.min(...members.map(node => (node.x ?? 0) - labelWidth(node) / 2), ...loopBounds.map(box => box.left)),
    right: Math.max(...members.map(node => (node.x ?? 0) + labelWidth(node) / 2), ...loopBounds.map(box => box.right)),
    top: Math.min(...members.map(node => (node.y ?? 0) - 40), ...loopBounds.map(box => box.top)),
    bottom: Math.max(...members.map(node => (node.y ?? 0) + 40), ...loopBounds.map(box => box.bottom))
  }));
  const columns = Math.max(1, Math.ceil(Math.sqrt(trees.length * 1.5)));
  const rows = Math.ceil(trees.length / columns);
  const columnWidths = Array.from({length: columns}, (_, column) => Math.max(0,
    ...boxes.filter((_, index) => index % columns === column).map(box => box.right - box.left)) + TREE_GAP);
  const rowHeights = Array.from({length: rows}, (_, row) => Math.max(0,
    ...boxes.filter((_, index) => Math.floor(index / columns) === row).map(box => box.bottom - box.top)) + TREE_GAP);

  trees.forEach(({members}, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const box = boxes[index];
    const offsetX = columnWidths.slice(0, column).reduce((sum, columnWidth) => sum + columnWidth, 0)
      + (columnWidths[column] - (box.right - box.left)) / 2 - box.left;
    const offsetY = rowHeights.slice(0, row).reduce((sum, rowHeight) => sum + rowHeight, 0)
      + (rowHeights[row] - (box.bottom - box.top)) / 2 - box.top;
    members.forEach(node => {
      node.x = (node.x ?? 0) + offsetX;
      node.y = (node.y ?? 0) + offsetY;
    });
  });
  if (!nodes.some(node => node.type === 'FACT'))
    clearConnectionsBetweenTrees(trees.map(({members}) => members), edges, links, shiftOf);
}

/**
 * Computes the layout: resolves the ends of all links to their nodes and positions the nodes. The diagram is
 * static, so the layout is computed once.
 */
export function createGraphLayout(nodes: LayoutNode[], links: LayoutLink[]): void {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const groups = new Map<string, LayoutLink[]>();
  links.forEach(link => {
    const key = JSON.stringify([endId(link.source), endId(link.target)]);
    groups.set(key, [...(groups.get(key) ?? []), link]);
  });
  groups.forEach(group => {
    if (group.length < 2)
      return;
    const spacing = Math.max(50, Math.max(...group.map(link => link.label?.length ?? 0)) * LABEL_CHAR_WIDTH + 16);
    group.forEach((link, index) => link.parallelOffset = isSelfLink(link)
      ? index * 40 : (index - (group.length - 1) / 2) * spacing);
  });
  for (const link of links) {
    const source = byId.get(endId(link.source));
    const target = byId.get(endId(link.target));
    if (source)
      link.source = source;
    if (target)
      link.target = target;
  }
  placeTrees(nodes, links.filter(link => typeof link.source !== 'string' && typeof link.target !== 'string'));
}
