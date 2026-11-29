// Clockwise outline in the wooden artwork's native 471 × 909 coordinates.
const plaque = [
  [167,2],[290,1],[356,6],[400,12],[422,18],[444,28],[456,40],[467,60],
  [469,86],[469,874],[464,894],[458,902],[451,905],[438,907],[46,907],
  [26,906],[16,902],[8,893],[3,884],[1,862],[1,86],[3,64],[8,50],
  [20,35],[32,26],[48,18],[102,7]
];

function arc(cx, cy, radius, start, sweep, steps) {
  return Array.from({length: steps + 1}, (_, i) => {
    const angle = start + sweep * i / steps;
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
  });
}

// Connect each segment of the outline across the depth of the card. Percentages
// keep each wall joined to both faces during resizing, pinch zoom and rotation.
function walls(points, width, height) {
  return points.map(([x,y], i) => {
    const [nextX,nextY] = points[(i + 1) % points.length];
    const dx = nextX - x, dy = nextY - y;
    const length = Math.hypot(dx,dy);
    const style = [
      'left:' + (x + dx / 2) / width * 100 + '%',
      'top:' + (y + dy / 2) / height * 100 + '%',
      'width:calc(' + length / width * 100 + '% + .18px)',
      '--heading:' + Math.atan2(dy,dx) + 'rad',
      '--shade:' + (.13 + .10 * (dy - dx) / length).toFixed(3)
    ];
    return '<i class="edge-facet" style="' + style.join(';') + '"></i>';
  }).join('');
}

const paperWidth = 320, paperHeight = paperWidth * 87 / 56, radius = 9;
const quarter = Math.PI / 2;
const paper = [
  ...arc(paperWidth-radius, radius, radius, -quarter, quarter, 2),
  ...arc(paperWidth-radius, paperHeight-radius, radius, 0, quarter, 2),
  ...arc(radius, paperHeight-radius, radius, quarter, quarter, 2),
  ...arc(radius, radius, radius, Math.PI, quarter, 2)
];

const paperEdge = walls(paper, paperWidth, paperHeight);
// Reverse the winding for the inside wall of the hanging hole.
const hole = arc(236,44,13.5,0,-2*Math.PI,12).slice(0,-1);
const woodEdge = walls(plaque,471,909) + walls(hole,471,909);

export function inspectionEdge(moduleId) {
  return moduleId === 'xiawu-liezhuan' ? woodEdge : paperEdge;
}
