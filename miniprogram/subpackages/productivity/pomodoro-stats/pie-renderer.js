const pieGeometry = require('./pie-geometry')
const pieLabelRenderer = require('./pie-label-renderer')
const pieSectorBuilder = require('./pie-sector-builder')

function sortSectorsBySelected(sectors, selectedSubject) {
  if (!selectedSubject) return sectors
  return sectors.slice().sort((a, b) => {
    const aSelected = a.subject.subject === selectedSubject ? 1 : 0
    const bSelected = b.subject.subject === selectedSubject ? 1 : 0
    return aSelected - bSelected
  })
}

function hasPositiveDuration(subjects) {
  return Array.isArray(subjects) && subjects.length &&
    subjects.some(item => Number(item && item.duration_sec) > 0)
}

function drawShadow(ctx, geometry, reveal, palette) {
  const { centerX, centerY, radius, tilt, depth } = geometry
  ctx.save()
  ctx.globalAlpha = reveal
  ctx.translate(centerX + 4, centerY + depth * 1.3)
  ctx.scale(1, tilt)
  const shadowGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 1.05)
  shadowGrad.addColorStop(0, palette.shadowStart)
  shadowGrad.addColorStop(0.5, palette.shadowMid)
  shadowGrad.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = shadowGrad
  ctx.beginPath()
  ctx.arc(0, 0, radius * 1.05, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// Only the front half of the ellipse has a visible wall. Two opposing
// arcs enclose it exactly, so depth costs one fill per visible slice.
function drawSideWalls(ctx, sectors, geometry) {
  const { centerX, centerY, radius, tilt, depth } = geometry
  ctx.save()
  ctx.translate(centerX, centerY)
  ctx.scale(1, tilt)
  for (const sector of sectors) {
    const start = Math.max(0, sector.startA)
    const end = Math.min(Math.PI, sector.endA)
    if (start >= end) continue
    if (!sector.wallGradient) {
      const gradient = ctx.createLinearGradient(0, 0, 0, radius + depth / tilt)
      sector._wallShades.forEach((color, i, shades) => gradient.addColorStop(i / (shades.length - 1), color))
      sector.wallGradient = gradient
    }
    ctx.beginPath()
    ctx.arc(0, 0, radius, start, end)
    ctx.arc(0, depth / tilt, radius, end, start, true)
    ctx.closePath()
    ctx.fillStyle = sector.wallGradient
    ctx.fill()
  }
  ctx.restore()
}

function drawTopSectors(ctx, sectors, selectedSubject, geometry, shade) {
  const { centerX, centerY, radius, tilt } = geometry
  for (const sector of sectors) {
    const selected = selectedSubject && sector.subject.subject === selectedSubject
    const mid = (sector.startA + sector.endA) / 2
    const cx = centerX + (selected ? Math.cos(mid) * 6 : 0)
    const cy = centerY + (selected ? Math.sin(mid) * 6 * tilt : 0)
    const fill = selected ? shade(sector.color, 12) : sector.color
    pieGeometry.drawEllipticSector(ctx, cx, cy, radius, tilt, sector.startA, sector.endA, fill)
  }
}

function drawSeparators(ctx, sectors, geometry, reveal, palette) {
  const { centerX, centerY, radius, tilt } = geometry
  ctx.save()
  ctx.globalAlpha = reveal
  ctx.translate(centerX, centerY)
  ctx.scale(1, tilt)
  ctx.strokeStyle = palette.separator
  ctx.lineWidth = 1
  sectors.forEach(sec => {
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(Math.cos(sec.startA) * radius, Math.sin(sec.startA) * radius)
    ctx.stroke()
  })
  ctx.restore()
}

function drawLighting(ctx, geometry, reveal) {
  const { centerX, centerY, radius, tilt } = geometry
  ctx.save()
  ctx.globalAlpha = reveal
  ctx.translate(centerX, centerY)
  ctx.scale(1, tilt)
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.clip()
  const lightGrad = ctx.createRadialGradient(
    -radius * 0.2, -radius * 0.2, 0,
    -radius * 0.2, -radius * 0.2, radius
  )
  lightGrad.addColorStop(0, 'rgba(255,255,255,0.14)')
  lightGrad.addColorStop(0.35, 'rgba(255,255,255,0.04)')
  lightGrad.addColorStop(0.7, 'rgba(0,0,0,0.04)')
  lightGrad.addColorStop(1, 'rgba(0,0,0,0.10)')
  ctx.fillStyle = lightGrad
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawSelectedMask(ctx, sectors, selectedSubject, geometry, palette) {
  const { centerX, centerY, radius, tilt } = geometry
  sectors.forEach(sec => {
    if (sec.subject.subject === selectedSubject) return
    ctx.save()
    ctx.globalAlpha = 0.12
    pieGeometry.drawEllipticSector(
      ctx, centerX, centerY, radius, tilt,
      sec.startA, sec.endA, palette.selectedMask
    )
    ctx.restore()
  })
}

/**
 * Renders one 3D pie frame.  `cache` is the page-owned per-dataset cache; the
 * renderer lazily fills `sectors`, `wallSteps`, and `labelLayout` on first use
 * so wall shades and label collisions are not recomputed on every frame.
 * All dependencies are explicit and no Page state is touched.
 */
function renderPieChart(options) {
  const {
    ctx,
    rect,
    subjects,
    dpr,
    selectedSubject,
    progress,
    includeLabels = true,
    cache,
    palette,
    shade,
  } = options
  if (!ctx || !rect || !rect.width) return

  const geometry = pieGeometry.getPieGeometry(rect)
  const { w, h } = geometry
  const reveal = Math.max(0, Math.min(1, (progress - 0.5) / 0.5))

  ctx.clearRect(0, 0, w, h)

  // The empty state is supplied by the WXML illustration. Canvas stays
  // transparent to avoid the old “empty pie + no data” overlay bleeding through
  // the illustration layer on real-device Canvas compositing.
  if (!hasPositiveDuration(subjects)) return

  if (!cache.sectors) {
    const built = pieSectorBuilder.buildPieSectors(subjects, geometry, shade)
    cache.sectors = built.sectors
    cache.wallSteps = built.wallSteps
    cache.labelLayout = built.labelLayout
  }

  if (reveal > 0) drawShadow(ctx, geometry, reveal, palette)
  // Animate the extrusion, keeping the proportions and hit targets accurate from frame one.
  geometry.depth *= 0.24 + progress * 0.76
  drawSideWalls(ctx, cache.sectors, geometry)
  drawTopSectors(ctx, sortSectorsBySelected(cache.sectors, selectedSubject), selectedSubject, geometry, shade)
  if (reveal > 0 && cache.sectors.length > 1) drawSeparators(ctx, cache.sectors, geometry, reveal, palette)
  if (reveal > 0) drawLighting(ctx, geometry, reveal)
  if (selectedSubject && reveal > 0.9) drawSelectedMask(ctx, cache.sectors, selectedSubject, geometry, palette)
  if (includeLabels) {
    pieLabelRenderer.drawPieLabels(ctx, cache.labelLayout, 1, palette, dpr)
  }
}

module.exports = {
  renderPieChart,
}
