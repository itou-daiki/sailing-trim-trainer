import { describe, expect, it } from 'vitest'
import { buildHullGeometry, HULL_SPECIFICATIONS } from './hullGeometry'
import { calculateTrim, outhaulEaseMillimeters, targetControls } from './trimModel'
import {
  AFT_VIEW_DEGREES,
  BOOM_END_CAMERA_OFFSET_MM,
  buildBoomGeometry,
  buildMastGeometry,
  buildRigHardpoints,
  buildRigSurfaces,
  CLASS_BOOM_SPECIFICATIONS,
  CLASS_MAST_SPECIFICATIONS,
  CLASS_RIG_SPECIFICATIONS,
  CLASS_SAIL_SPECIFICATIONS,
  createBoomAftSailCamera,
  createBoomEndCamera,
  createSternObservationCamera,
  fitProjection,
  getLevelRow,
  mastBendMillimeters,
  mastBendAtHeightMillimeters,
  mastBendProfileMillimeters,
  mastRakeAngleDegrees,
  measureSurfaceRow,
  projectBoomEndCoordinate,
  projectCoordinate,
  projectSurface,
  SAIL_GEOMETRY_UNIT_MM,
  STERN_CAMERA_DISTANCE_IN_HULL_LENGTHS,
  STERN_CAMERA_EYE_ABOVE_TRANSOM_MM,
  sectionAtHeight,
  SIDE_ELEVATION_DEGREES,
  SIDE_OBLIQUE_DEGREES,
} from './sailGeometry'

const LEVELS = ['lower', 'middle', 'upper'] as const

describe('single sail surface geometry', () => {
  it('matches the sampled M-12 and current N17-L26 product silhouettes', () => {
    const reference = {
      '420': [
        [0.125, 0.926], [0.25, 0.842], [0.5, 0.649], [0.75, 0.421], [0.875, 0.246],
      ],
      '470': [
        [0.125, 0.934], [0.25, 0.86], [0.5, 0.663], [0.75, 0.399], [0.875, 0.225],
      ],
    } as const

    for (const boat of ['420', '470'] as const) {
      for (const [height, expectedRatio] of reference[boat]) {
        const station = CLASS_SAIL_SPECIFICATIONS[boat].main.outline.find(
          (candidate) => candidate.height === height,
        )
        expect(station?.chordRatio).toBeCloseTo(expectedRatio, 3)
      }
    }
  })

  it('uses the class mast limit distance for mainsail luff height', () => {
    for (const boat of ['420', '470'] as const) {
      const result = calculateTrim(boat, 45, 12, targetControls(boat, 45, 12))
      const mast = buildMastGeometry(
        boat,
        result.actual.main.mastBend,
        result.actual.main.mastBendProfile,
      )
      const lowerPoint = mast.centreline[1]
      const upperPoint = mast.centreline.at(-1)!

      expect(Math.hypot(
        upperPoint.x - lowerPoint.x,
        upperPoint.y - lowerPoint.y,
        upperPoint.z - lowerPoint.z,
      ) * SAIL_GEOMETRY_UNIT_MM).toBeCloseTo(
        CLASS_SAIL_SPECIFICATIONS[boat].main.luffMm,
        8,
      )
    }
  })

  it('keeps every class-rule jib corner dimension under all sheet angles', () => {
    for (const boat of ['420', '470'] as const) {
      const result = calculateTrim(boat, 90, 12, targetControls(boat, 90, 12))
      const specification = CLASS_SAIL_SPECIFICATIONS[boat].jib
      for (const angle of [5, 20, 45, 70]) {
        const jib = buildRigSurfaces(boat, {
          ...result.actual,
          jib: { ...result.actual.jib, angle },
        }).jib
        const tack = jib.rows[0].points[0]
        const clew = jib.rows[0].points.at(-1)!
        const head = jib.rows.at(-1)!.points[0]
        const aftHead = jib.rows.at(-1)!.points.at(-1)!
        const distanceMm = (a: typeof tack, b: typeof tack) =>
          Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * SAIL_GEOMETRY_UNIT_MM

        expect(distanceMm(tack, head)).toBeCloseTo(specification.luffMm, 6)
        expect(distanceMm(head, clew)).toBeCloseTo(specification.leechMm, 6)
        expect(distanceMm(tack, clew)).toBeCloseTo(specification.footMm, 6)
        expect(distanceMm(head, aftHead)).toBeCloseTo(specification.topWidthMm, 6)
      }
    }
  })

  it('locks the complete jib luff while sheet angle and twist change', () => {
    const result = calculateTrim('420', 90, 12, targetControls('420', 90, 12))
    const baseline = buildRigSurfaces('420', result.actual).jib
    const changed = buildRigSurfaces('420', {
      ...result.actual,
      jib: {
        ...result.actual.jib,
        angle: 70,
        sections: {
          lower: { ...result.actual.jib.sections.lower, twist: 1 },
          middle: { ...result.actual.jib.sections.middle, twist: 14 },
          upper: { ...result.actual.jib.sections.upper, twist: 25 },
        },
      },
    }).jib

    expect(changed.rows.map((row) => row.points[0])).toEqual(
      baseline.rows.map((row) => row.points[0]),
    )
  })

  it('varies shape continuously below 25% and above 75% instead of freezing it', () => {
    const shape = calculateTrim(
      '470',
      90,
      16,
      targetControls('470', 90, 16),
    ).actual.main
    const bottom = sectionAtHeight(shape, 0)
    const lower = sectionAtHeight(shape, 0.25)
    const justBelowLower = sectionAtHeight(shape, 0.249)
    const justAboveLower = sectionAtHeight(shape, 0.251)
    const upper = sectionAtHeight(shape, 0.75)
    const top = sectionAtHeight(shape, 1)

    expect(bottom.draftDepth).not.toBeCloseTo(lower.draftDepth, 6)
    expect(top.twist).not.toBeCloseTo(upper.twist, 6)
    expect(justBelowLower.draftDepth).toBeCloseTo(justAboveLower.draftDepth, 3)
    expect(Number.isFinite(bottom.draftPosition)).toBe(true)
    expect(Number.isFinite(top.twist)).toBe(true)
  })

  it('keeps the class-rule jib outline fair between its straight luff and leech', () => {
    for (const boat of ['420', '470'] as const) {
      const ratios = CLASS_SAIL_SPECIFICATIONS[boat].jib.outline.map(
        (station) => station.chordRatio,
      )
      const stepChanges = ratios.slice(2).map((ratio, index) =>
        Math.abs((ratio - ratios[index + 1]) - (ratios[index + 1] - ratios[index])),
      )
      expect(Math.max(...stepChanges)).toBeLessThan(0.0021)
      expect(ratios.every((ratio, index) => index === 0 || ratio < ratios[index - 1])).toBe(true)
    }
  })

  it('keeps rule dimensions while using the sailmaker silhouette as horizontal chords', () => {
    for (const boat of ['420', '470'] as const) {
      const result = calculateTrim(boat, 45, 12, targetControls(boat, 45, 12))
      const pair = {
        ...result.actual,
        main: { ...result.actual.main, mastBend: 0 },
      }
      const surfaces = buildRigSurfaces(boat, pair)
      const specification = CLASS_SAIL_SPECIFICATIONS[boat]
      const chordLength = (row: (typeof surfaces.main.rows)[number]) => {
        const luff = row.points[0]
        const leech = row.points.at(-1)!
        return Math.hypot(
          leech.x - luff.x,
          leech.y - luff.y,
          leech.z - luff.z,
        )
      }

      expect(chordLength(surfaces.main.rows[0])).toBeCloseTo(
        (
          CLASS_BOOM_SPECIFICATIONS[boat].outerPointMm -
          specification.main.tackSetbackMm -
          pair.main.footEaseMm
        ) / SAIL_GEOMETRY_UNIT_MM,
        10,
      )
      expect(chordLength(getLevelRow(surfaces.main, 'middle'))).toBeCloseTo(
        (
          (CLASS_BOOM_SPECIFICATIONS[boat].outerPointMm - specification.main.tackSetbackMm) *
          specification.main.outline.find((station) => station.height === 0.5)!.chordRatio -
          pair.main.footEaseMm * 0.5 ** 3
        ) /
          SAIL_GEOMETRY_UNIT_MM,
        10,
      )
      expect(chordLength(surfaces.jib.rows[0])).toBeCloseTo(
        specification.jib.footMm / SAIL_GEOMETRY_UNIT_MM,
        10,
      )
      expect(surfaces.main.rows.filter((row) => row.battenStartU !== undefined)).toHaveLength(
        specification.main.battens.length,
      )
      expect(surfaces.jib.rows.filter((row) => row.battenStartU !== undefined)).toHaveLength(
        specification.jib.battens.length,
      )
    }
  })

  it('keeps 470 taller and broader than 420 instead of uniformly scaling one outline', () => {
    const surfaces = (boat: '420' | '470') => {
      const result = calculateTrim(boat, 45, 12, targetControls(boat, 45, 12))
      return buildRigSurfaces(boat, {
        ...result.actual,
        main: { ...result.actual.main, mastBend: 0 },
      })
    }
    const fourTwenty = surfaces('420')
    const fourSeventy = surfaces('470')
    const fourTwentyShape = calculateTrim('420', 45, 12, targetControls('420', 45, 12)).actual.main
    const fourSeventyShape = calculateTrim('470', 45, 12, targetControls('470', 45, 12)).actual.main
    const height = (surface: typeof fourTwenty.main) =>
      surface.rows.at(-1)!.points[0].z - surface.rows[0].points[0].z
    const chord = (surface: typeof fourTwenty.main, level: (typeof LEVELS)[number]) => {
      const row = getLevelRow(surface, level)
      const luff = row.points[0]
      const leech = row.points.at(-1)!
      return Math.hypot(
        leech.x - luff.x,
        leech.y - luff.y,
        leech.z - luff.z,
      )
    }

    const verticalHeightRatio =
      5750 * Math.cos(mastRakeAngleDegrees('470') * Math.PI / 180) /
      (4900 * Math.cos(mastRakeAngleDegrees('420') * Math.PI / 180))
    expect(height(fourSeventy.main) / height(fourTwenty.main)).toBeCloseTo(
      verticalHeightRatio,
      3,
    )
    expect(chord(fourSeventy.main, 'middle') / chord(fourTwenty.main, 'middle')).toBeCloseTo(
      (
        (2650 - 10) * 0.663 - fourSeventyShape.footEaseMm * 0.5 ** 3
      ) / (
        (2400 - 20) * 0.649 - fourTwentyShape.footEaseMm * 0.5 ** 3
      ),
      10,
    )
    expect(fourTwenty.main.rows.filter((row) => row.battenStartU !== undefined)).toHaveLength(4)
    expect(fourSeventy.main.rows.filter((row) => row.battenStartU !== undefined)).toHaveLength(3)
  })

  it('realizes every displayed section value in the 3D mesh', () => {
    const result = calculateTrim('420', 90, 12, targetControls('420', 90, 12))
    const surfaces = buildRigSurfaces('420', result.actual)

    for (const sailKey of ['main', 'jib'] as const) {
      for (const level of LEVELS) {
        const expected = result.actual[sailKey].sections[level]
        const measured = measureSurfaceRow(
          getLevelRow(surfaces[sailKey], level),
          result.actual[sailKey].angle,
        )

        expect(measured.draftDepth).toBeCloseTo(expected.draftDepth, 10)
        expect(measured.draftPosition).toBeCloseTo(expected.draftPosition, 10)
        expect(measured.twist).toBeCloseTo(expected.twist, 10)
        expect(measured.entryAngle).toBeGreaterThan(0)
        expect(measured.exitAngle).toBeGreaterThan(0)
      }
    }
  })

  it('keeps the surface mesh uniform while locating each draft peak exactly', () => {
    const result = calculateTrim('470', 45, 16, targetControls('470', 45, 16))
    const surfaces = buildRigSurfaces('470', result.actual)

    for (const sailKey of ['main', 'jib'] as const) {
      for (const level of LEVELS) {
        const row = getLevelRow(surfaces[sailKey], level)
        const lastColumn = row.points.length - 1

        row.points.forEach((point, column) => {
          expect(point.u).toBeCloseTo(column / lastColumn, 12)
        })
        expect(row.draftPeak.u).toBeCloseTo(
          result.actual[sailKey].sections[level].draftPosition,
          12,
        )
        expect(row.draftPeak.id).toContain(':draft-peak')
      }
    }
  })

  it('reports finite entry and exit angles for professional stripe comparison', () => {
    const result = calculateTrim('470', 45, 16, targetControls('470', 45, 16))
    const row = getLevelRow(buildRigSurfaces('470', result.actual).main, 'middle')
    const measured = measureSurfaceRow(row, result.actual.main.angle)

    expect(Number.isFinite(measured.entryAngle)).toBe(true)
    expect(Number.isFinite(measured.exitAngle)).toBe(true)
    expect(measured.entryAngle).toBeGreaterThan(measured.exitAngle)
  })

  it('projects the same vertex identities through all three cameras', () => {
    const result = calculateTrim('470', 45, 14, targetControls('470', 45, 14))
    const surface = buildRigSurfaces('470', result.actual).main
    const views = ['top', 'side', 'aft'] as const
    const projected = views.map((view) => projectSurface(surface, view))
    const ids = projected.map((projection) =>
      projection.rows.flatMap((row) => row.points.map((point) => point.id)),
    )

    expect(ids[1]).toEqual(ids[0])
    expect(ids[2]).toEqual(ids[0])

    const source = surface.rows[4].points[9]
    const top = projected[0].rows[4].points[9]
    const side = projected[1].rows[4].points[9]
    const aft = projected[2].rows[4].points[9]
    const oblique = (SIDE_OBLIQUE_DEGREES * Math.PI) / 180
    const elevation = (SIDE_ELEVATION_DEGREES * Math.PI) / 180
    const aftView = (AFT_VIEW_DEGREES * Math.PI) / 180

    expect(top.x).toBeCloseTo(source.x, 12)
    expect(top.y).toBeCloseTo(source.y, 12)
    expect(side.x).toBeCloseTo(source.x * Math.cos(oblique) + source.y * Math.sin(oblique), 12)
    expect(side.y).toBeCloseTo(
      -source.x * Math.sin(elevation) * Math.sin(oblique) +
      source.y * Math.sin(elevation) * Math.cos(oblique) +
      source.z * Math.cos(elevation),
      12,
    )
    expect(aft.x).toBeCloseTo(
      source.y * Math.cos(aftView) - source.x * Math.sin(aftView),
      12,
    )
    expect(aft.y).toBeCloseTo(source.z, 12)
    expect(AFT_VIEW_DEGREES).toBe(0)
    expect(aft.x).toBeCloseTo(source.y, 12)
  })

  it('locks each boom outer point to the current class-rule distance', () => {
    for (const boat of ['420', '470'] as const) {
      const result = calculateTrim(boat, 45, 12, targetControls(boat, 45, 12))
      const boom = buildBoomGeometry(boat, buildRigSurfaces(boat, result.actual).main)
      const [start] = boom.centreline
      const [, end] = boom.centreline
      const length = Math.hypot(end.x - start.x, end.y - start.y)
      const direction = {
        x: (end.x - start.x) / length,
        y: (end.y - start.y) / length,
      }
      const distanceMm = (point: typeof start) => (
        (point.x - start.x) * direction.x +
        (point.y - start.y) * direction.y
      ) * SAIL_GEOMETRY_UNIT_MM

      expect(distanceMm(boom.outerPoint)).toBeCloseTo(
        CLASS_BOOM_SPECIFICATIONS[boat].outerPointMm,
        10,
      )
      expect(distanceMm(boom.aftEnd.center)).toBeCloseTo(
        CLASS_BOOM_SPECIFICATIONS[boat].outerPointMm +
          CLASS_BOOM_SPECIFICATIONS[boat].aftEndFittingMm,
        10,
      )
      const markPositions = boom.limitMarkFaces.flat().map((point) => distanceMm(point))
      expect(Math.max(...markPositions) - Math.min(...markPositions)).toBeCloseTo(
        CLASS_BOOM_SPECIFICATIONS[boat].limitMarkWidthMm,
        10,
      )
    }
  })

  it('places the mainsail clew at the physical outhaul distance inboard of the black band', () => {
    for (const boat of ['420', '470'] as const) {
      for (const angle of [45, 90, 140]) {
        for (const outhaul of [0, 50, 100]) {
          const result = calculateTrim(boat, angle, 12, {
            ...targetControls(boat, angle, 12),
            outhaul,
          })
          const main = buildRigSurfaces(boat, result.actual).main
          const boom = buildBoomGeometry(boat, main)
          const [start, end] = boom.centreline
          const length = Math.hypot(end.x - start.x, end.y - start.y)
          const direction = {
            x: (end.x - start.x) / length,
            y: (end.y - start.y) / length,
          }
          const clew = main.rows[0].points.at(-1)!
          const clewToBandMm = (
            (boom.outerPoint.x - clew.x) * direction.x +
            (boom.outerPoint.y - clew.y) * direction.y
          ) * SAIL_GEOMETRY_UNIT_MM

          expect(clewToBandMm).toBeCloseTo(outhaulEaseMillimeters(outhaul), 6)
        }
      }
    }
  })

  it('builds each mast as a class-sized closed spar instead of a display line', () => {
    for (const boat of ['420', '470'] as const) {
      const mast = buildMastGeometry(boat, 0.05)
      const specification = CLASS_MAST_SPECIFICATIONS[boat]
      const section = mast.sections[Math.floor(mast.sections.length / 2)]
      const pointDistanceMm = (a: typeof section[number], b: typeof a) =>
        Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * SAIL_GEOMETRY_UNIT_MM
      const foreAftMm = pointDistanceMm(section[0], section[6])
      const transverseMm = pointDistanceMm(section[3], section[9])

      expect(foreAftMm).toBeCloseTo(specification.foreAftMm, 8)
      expect(transverseMm).toBeCloseTo(specification.transverseMm, 8)
      expect(mast.faces).toHaveLength((mast.sections.length - 1) * 12)
      expect(mast.bottom).toHaveLength(12)
      expect(mast.top).toHaveLength(12)
    }
  })

  it('attaches the entire mainsail foot to the boom top centreline', () => {
    const midpoint = (a: { x: number; y: number; z: number }, b: typeof a) => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      z: (a.z + b.z) / 2,
    })

    for (const boat of ['420', '470'] as const) {
      for (const angle of [45, 90, 140]) {
        const controls = {
          ...targetControls(boat, angle, 14),
          outhaul: 0,
        }
        const result = calculateTrim(boat, angle, 14, controls)
        const main = buildRigSurfaces(boat, result.actual).main
        const boom = buildBoomGeometry(boat, main)
        const foot = main.rows[0].points
        const tack = foot[0]
        const clew = foot.at(-1)!
        const topFace = boom.faces[0]
        const boomTopStart = midpoint(topFace[0], topFace[3])

        expect(boom.tack).toEqual(tack)
        expect(boomTopStart.z).toBeCloseTo(tack.z, 12)
        expect(Math.hypot(
          tack.x - boomTopStart.x,
          tack.y - boomTopStart.y,
        ) * SAIL_GEOMETRY_UNIT_MM).toBeCloseTo(
          CLASS_SAIL_SPECIFICATIONS[boat].main.tackSetbackMm,
          10,
        )
        for (const point of foot) {
          expect(point.x).toBeCloseTo(tack.x + (clew.x - tack.x) * point.u, 12)
          expect(point.y).toBeCloseTo(tack.y + (clew.y - tack.y) * point.u, 12)
          expect(point.z).toBeCloseTo(tack.z + (clew.z - tack.z) * point.u, 12)
        }
      }
    }
  })

  it('aligns the boom-end camera with the boom and shows its mouth face-on', () => {
    const polygonArea = (points: Array<{ x: number; y: number }>) => Math.abs(
      points.reduce((sum, point, index) => {
        const next = points[(index + 1) % points.length]
        return sum + point.x * next.y - next.x * point.y
      }, 0) / 2,
    )

    for (const boat of ['420', '470'] as const) {
      const result = calculateTrim(boat, 45, 12, targetControls(boat, 45, 12))
      const boom = buildBoomGeometry(boat, buildRigSurfaces(boat, result.actual).main)
      const [start, end] = boom.centreline
      const boomAzimuth = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI
      const outer = boom.aftEnd.outer.map((point) =>
        projectCoordinate(point, 'aft', boomAzimuth))
      const inner = boom.aftEnd.inner.map((point) =>
        projectCoordinate(point, 'aft', boomAzimuth))
      const sightline = boom.centreline.map((point) =>
        projectCoordinate(point, 'aft', boomAzimuth))

      expect(sightline[0].x).toBeCloseTo(sightline[1].x, 12)
      expect(polygonArea(outer)).toBeGreaterThan(0)
      expect(polygonArea(inner)).toBeGreaterThan(0)
      expect(polygonArea(outer)).toBeGreaterThan(polygonArea(inner))
    }
  })

  it('uses a real boom-end eye point so the mouth is nearer and larger than the mast end', () => {
    const polygonArea = (points: Array<{ x: number; y: number }>) => Math.abs(
      points.reduce((sum, point, index) => {
        const next = points[(index + 1) % points.length]
        return sum + point.x * next.y - next.x * point.y
      }, 0) / 2,
    )

    for (const boat of ['420', '470'] as const) {
      for (const trueWindAngle of [45, 90, 140]) {
        const result = calculateTrim(
          boat,
          trueWindAngle,
          12,
          targetControls(boat, trueWindAngle, 12),
        )
        const main = buildRigSurfaces(boat, result.actual).main
        const boom = buildBoomGeometry(boat, main)
        const [start, end] = boom.centreline
        const camera = createBoomEndCamera(start, end)
        const startProjection = projectBoomEndCoordinate(start, camera)
        const endProjection = projectBoomEndCoordinate(end, camera)
        const startSection = boom.faces.map((face) => face[0])
        const startArea = polygonArea(startSection.map((point) =>
          projectBoomEndCoordinate(point, camera)))
        const mouthArea = polygonArea(boom.aftEnd.outer.map((point) =>
          projectBoomEndCoordinate(point, camera)))
        const cameraOffsetMm = Math.hypot(
          camera.origin.x - end.x,
          camera.origin.y - end.y,
        ) * SAIL_GEOMETRY_UNIT_MM

        expect(cameraOffsetMm).toBeCloseTo(BOOM_END_CAMERA_OFFSET_MM, 10)
        expect(endProjection.depth).toBeGreaterThan(0)
        expect(startProjection.depth).toBeGreaterThan(endProjection.depth)
        expect(endProjection.x).toBeCloseTo(0, 12)
        expect(endProjection.y).toBeCloseTo(0, 12)
        expect(startProjection.x).toBeCloseTo(0, 12)
        expect(startProjection.y).toBeCloseTo(0, 12)
        expect(mouthArea).toBeGreaterThan(startArea)

        const starboardDatum = {
          x: camera.origin.x + camera.forward.x + camera.right.x * 0.1,
          y: camera.origin.y + camera.forward.y + camera.right.y * 0.1,
          z: camera.origin.z,
        }
        expect(projectBoomEndCoordinate(starboardDatum, camera).x).toBeGreaterThan(0)

        const projectedMain = projectSurface(
          main,
          'aft',
          AFT_VIEW_DEGREES,
          (point) => projectBoomEndCoordinate(point, camera),
        )
        expect(projectedMain.rows.flatMap((row) => row.points).every((point) =>
          Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true)
      }
    }
  })

  it('keeps the eye behind the boom while aiming the camera up through the mainsail', () => {
    for (const boat of ['420', '470'] as const) {
      for (const trueWindAngle of [45, 90, 140]) {
        const result = calculateTrim(
          boat,
          trueWindAngle,
          12,
          targetControls(boat, trueWindAngle, 12),
        )
        const main = buildRigSurfaces(boat, result.actual).main
        const boom = buildBoomGeometry(boat, main)
        const [start, end] = boom.centreline
        const target = {
          x: start.x + (end.x - start.x) * 0.43,
          y: start.y + (end.y - start.y) * 0.43,
          z: start.z + CLASS_SAIL_SPECIFICATIONS[boat].main.luffMm /
            SAIL_GEOMETRY_UNIT_MM * 0.5,
        }
        const camera = createBoomAftSailCamera(start, end, target)
        const targetProjection = projectBoomEndCoordinate(target, camera)
        const cameraOffsetMm = Math.hypot(
          camera.origin.x - end.x,
          camera.origin.y - end.y,
          camera.origin.z - end.z,
        ) * SAIL_GEOMETRY_UNIT_MM

        expect(cameraOffsetMm).toBeCloseTo(BOOM_END_CAMERA_OFFSET_MM, 10)
        expect(targetProjection.x).toBeCloseTo(0, 12)
        expect(targetProjection.y).toBeCloseTo(0, 12)
        expect(camera.forward.z).toBeGreaterThan(0)

        const projectedMain = projectSurface(
          main,
          'aft',
          AFT_VIEW_DEGREES,
          (point) => projectBoomEndCoordinate(point, camera),
        )
        expect(projectedMain.rows.flatMap((row) => row.points).every((point) =>
          Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true)
      }
    }
  })

  it('places the observation eye low and centred behind each class transom', () => {
    for (const boat of ['420', '470'] as const) {
      const hull = buildHullGeometry(boat)
      const specification = HULL_SPECIFICATIONS[boat]
      const transom = {
        x: specification.mastFromAftMm / SAIL_GEOMETRY_UNIT_MM,
        y: 0,
        z: -40 / SAIL_GEOMETRY_UNIT_MM,
      }
      const target = {
        x: 0,
        y: 0,
        z: CLASS_SAIL_SPECIFICATIONS[boat].main.luffMm /
          SAIL_GEOMETRY_UNIT_MM * 0.47,
      }
      const distanceMm = specification.lengthMm *
        STERN_CAMERA_DISTANCE_IN_HULL_LENGTHS
      const camera = createSternObservationCamera(transom, target, distanceMm)
      const targetProjection = projectBoomEndCoordinate(target, camera)
      const transomProjection = projectBoomEndCoordinate(hull.sections[0][4], camera)

      expect((camera.origin.x - transom.x) * SAIL_GEOMETRY_UNIT_MM)
        .toBeCloseTo(distanceMm, 10)
      expect((camera.origin.z - transom.z) * SAIL_GEOMETRY_UNIT_MM)
        .toBeCloseTo(STERN_CAMERA_EYE_ABOVE_TRANSOM_MM, 10)
      expect(camera.origin.y).toBe(0)
      expect(camera.forward.x).toBeLessThan(0)
      expect(camera.forward.z).toBeGreaterThan(0)
      expect(targetProjection.x).toBeCloseTo(0, 12)
      expect(targetProjection.y).toBeCloseTo(0, 12)
      expect(transomProjection.depth).toBeGreaterThan(0)
    }
  })

  it('anchors the jib at the deck fitting and treats hoist height as a halyard limit', () => {
    for (const boat of ['420', '470'] as const) {
      const hardpoints = buildRigHardpoints(boat)
      const mast = buildMastGeometry(boat)
      const rig = CLASS_RIG_SPECIFICATIONS[boat]
      const jib = CLASS_SAIL_SPECIFICATIONS[boat].jib
      const distanceMm = (a: typeof hardpoints.jibTack, b: typeof a) =>
        Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * SAIL_GEOMETRY_UNIT_MM

      expect(distanceMm(mast.centreline[1], hardpoints.mastHeel))
        .toBeCloseTo(rig.lowerPointHeightMm, 8)
      expect((hardpoints.jibHead.z - hardpoints.mastHeel.z) * SAIL_GEOMETRY_UNIT_MM)
        .toBeLessThan(rig.headsailHoistHeightMm)
      expect(distanceMm(hardpoints.jibTack, hardpoints.jibHead))
        .toBeCloseTo(jib.luffMm, 8)
      expect(distanceMm(hardpoints.jibTack, hardpoints.jibHalyardHoist))
        .toBeGreaterThan(jib.luffMm)
      expect(hardpoints.jibTack.x).toBeCloseTo(hardpoints.stemhead.x, 12)
      expect(hardpoints.jibTack.y).toBe(0)
      expect(hardpoints.jibTack.z).toBeCloseTo(hardpoints.stemhead.z, 12)
      expect(Math.abs(hardpoints.jibHead.x - hardpoints.mainHead.x) * SAIL_GEOMETRY_UNIT_MM)
        .toBeGreaterThan(100)
    }
  })

  it('separates loaded tuning bend from the 40 mm unloaded spar rule', () => {
    for (const boat of ['420', '470'] as const) {
      const result = calculateTrim(boat, 45, 20, targetControls(boat, 45, 20))
      const extreme = buildRigSurfaces(boat, {
        ...result.actual,
        main: { ...result.actual.main, mastBend: 1 },
      }).main
      const straight = buildRigSurfaces(boat, {
        ...result.actual,
        main: { ...result.actual.main, mastBend: 0 },
      }).main
      const maximumDeflectionMm = Math.max(
        ...extreme.rows.map((row, index) =>
          Math.abs(row.points[0].x - straight.rows[index].points[0].x)),
      ) * SAIL_GEOMETRY_UNIT_MM

      expect(maximumDeflectionMm).toBeLessThanOrEqual(
        CLASS_RIG_SPECIFICATIONS[boat].loadedBendMaxMm + 1e-8,
      )
      expect(maximumDeflectionMm).toBeGreaterThan(
        CLASS_RIG_SPECIFICATIONS[boat].loadedBendMaxMm * 0.9,
      )
      expect(mastBendMillimeters(boat, 0.012)).toBe(
        CLASS_RIG_SPECIFICATIONS[boat].tuningPrebendRangeMm[0],
      )
      expect(maximumDeflectionMm).toBeGreaterThan(
        CLASS_RIG_SPECIFICATIONS[boat].mastCurvatureMm,
      )
    }
  })

  it('moves the upper mast more than the middle when Cunningham is pulled', () => {
    for (const boat of ['420', '470'] as const) {
      const controls = targetControls(boat, 45, 16)
      const loose = calculateTrim(boat, 45, 16, {
        ...controls,
        cunningham: 0,
      }).actual.main
      const tight = calculateTrim(boat, 45, 16, {
        ...controls,
        cunningham: 100,
      }).actual.main
      const looseStations = mastBendProfileMillimeters(
        boat,
        loose.mastBend,
        loose.mastBendProfile,
      )
      const tightStations = mastBendProfileMillimeters(
        boat,
        tight.mastBend,
        tight.mastBendProfile,
      )

      expect(tightStations.upper - looseStations.upper).toBeGreaterThan(
        tightStations.middle - looseStations.middle,
      )
      expect(mastBendAtHeightMillimeters(
        boat,
        tight.mastBend,
        tight.mastBendProfile,
        0.75,
      )).toBeCloseTo(tightStations.upper, 8)
      expect(mastBendAtHeightMillimeters(
        boat,
        tight.mastBend,
        tight.mastBendProfile,
        1,
      )).toBe(0)
    }
  })

  it('keeps a curved solid mast at the class prebend floor with live controls eased', () => {
    for (const boat of ['420', '470'] as const) {
      const controls = {
        ...targetControls(boat, 140, 4),
        mainSheet: 0,
        vang: 0,
        cunningham: 0,
        chock: 0,
        forePuller: 0,
        aftPuller: 0,
      }
      const main = calculateTrim(boat, 140, 4, controls).actual.main
      const mast = buildMastGeometry(
        boat,
        main.mastBend,
        main.mastBendProfile,
      )
      const lower = mast.centreline[0]
      const upper = mast.centreline.at(-1)!
      const axis = {
        x: upper.x - lower.x,
        y: upper.y - lower.y,
        z: upper.z - lower.z,
      }
      const axisLengthSquared = axis.x ** 2 + axis.y ** 2 + axis.z ** 2
      const maximumOffsetMm = Math.max(...mast.centreline.map((point) => {
        const amount = (
          (point.x - lower.x) * axis.x +
          (point.y - lower.y) * axis.y +
          (point.z - lower.z) * axis.z
        ) / axisLengthSquared
        const baseline = {
          x: lower.x + axis.x * amount,
          y: lower.y + axis.y * amount,
          z: lower.z + axis.z * amount,
        }
        return Math.hypot(
          point.x - baseline.x,
          point.y - baseline.y,
          point.z - baseline.z,
        ) * SAIL_GEOMETRY_UNIT_MM
      }))

      expect(Math.abs(
        maximumOffsetMm -
        CLASS_RIG_SPECIFICATIONS[boat].tuningPrebendRangeMm[0],
      )).toBeLessThan(1)
      expect(mast.faces.length).toBeGreaterThan(100)
      expect(mast.sections[0].length).toBe(12)
    }
  })

  it('uses the class tuning rake and never hooks the mast back towards the bow', () => {
    expect(mastRakeAngleDegrees('420')).toBeGreaterThan(6)
    expect(mastRakeAngleDegrees('420')).toBeLessThan(8)
    expect(mastRakeAngleDegrees('470')).toBeGreaterThan(8)
    expect(mastRakeAngleDegrees('470')).toBeLessThan(10)

    for (const boat of ['420', '470'] as const) {
      const target = targetControls(boat, 45, 16)
      const controlCases = [
        target,
        {
          ...target,
          vang: 0,
          cunningham: 0,
          chock: 100,
          forePuller: 0,
          aftPuller: 100,
        },
        {
          ...target,
          vang: 100,
          cunningham: 100,
          chock: 0,
          forePuller: 100,
          aftPuller: 0,
        },
      ]

      for (const controls of controlCases) {
        const main = calculateTrim(boat, 45, 16, controls).actual.main
        const mast = buildMastGeometry(boat, main.mastBend, main.mastBendProfile)
        for (let index = 1; index < mast.centreline.length; index += 1) {
          expect(mast.centreline[index].x).toBeGreaterThan(
            mast.centreline[index - 1].x,
          )
          expect(mast.centreline[index].z).toBeGreaterThan(
            mast.centreline[index - 1].z,
          )
        }
      }
    }
  })

  it('keeps one smooth fore-and-aft bow instead of adding a second upper hook', () => {
    for (const boat of ['420', '470'] as const) {
      const target = targetControls(boat, 45, 16)
      const controlCases = [
        target,
        { ...target, vang: 0, cunningham: 0, chock: 100, forePuller: 0, aftPuller: 100 },
        { ...target, vang: 100, cunningham: 100, chock: 0, forePuller: 100, aftPuller: 0 },
      ]

      for (const controls of controlCases) {
        const main = calculateTrim(boat, 45, 16, controls).actual.main
        const samples = Array.from({ length: 101 }, (_, index) =>
          mastBendAtHeightMillimeters(
            boat,
            main.mastBend,
            main.mastBendProfile,
            index / 100,
          ))
        const slopeSigns = samples.slice(1).map((value, index) =>
          Math.sign(value - samples[index]))
        const nonZeroSigns = slopeSigns.filter((sign) => sign !== 0)
        const directionChanges = nonZeroSigns.slice(1).filter(
          (sign, index) => sign !== nonZeroSigns[index],
        )

        expect(directionChanges).toHaveLength(1)
        expect(nonZeroSigns[0]).toBe(1)
        expect(nonZeroSigns.at(-1)).toBe(-1)
      }
    }
  })

  it('tapers the solid masthead instead of ending as a constant-width tube', () => {
    for (const boat of ['420', '470'] as const) {
      const mast = buildMastGeometry(boat, 0.05)
      const diameter = (section: typeof mast.sections[number]) =>
        Math.hypot(
          section[0].x - section[6].x,
          section[0].y - section[6].y,
          section[0].z - section[6].z,
        )
      const middle = mast.sections[Math.floor(mast.sections.length / 2)]
      expect(diameter(mast.top)).toBeLessThan(diameter(middle) * 0.65)
    }
  })

  it('centres the hull centreplane in plan and true-aft fitted views', () => {
    const asymmetric = [
      { x: -1.2, y: -0.45 },
      { x: 1.5, y: 1.15 },
      { x: 0, y: 0 },
    ]
    const top = fitProjection(asymmetric, 760, 160, 'top')
    const aft = fitProjection(asymmetric, 420, 330, 'aft')

    expect(top({ x: 0, y: 0 }).y).toBeCloseTo(80, 12)
    expect(aft({ x: 0, y: 0 }).x).toBeCloseTo(210, 12)
  })

  it('keeps the whole geometry finite across boats, courses, winds, and control edges', () => {
    const values = [0, 50, 100]

    for (const boat of ['420', '470'] as const) {
      for (const angle of [40, 45, 90, 140, 160]) {
        for (const wind of [4, 8, 12, 18, 22]) {
          const target = targetControls(boat, angle, wind)
          for (const edge of values) {
            for (const pullers of [
              { forePuller: edge, aftPuller: 0 },
              { forePuller: 0, aftPuller: edge },
            ]) {
              const controls = {
                ...target,
                vang: edge,
                cunningham: 100 - edge,
                outhaul: edge,
                chock: 100 - edge,
                ...pullers,
                jibHeight: edge,
                jibLeadForeAft: 100 - edge,
              }
              const result = calculateTrim(boat, angle, wind, controls)
              const surfaces = buildRigSurfaces(boat, result.actual)

              for (const sail of ['main', 'jib'] as const) {
                // Inspect every vertex without constructing three matchers per point.
                const invalid = surfaces[sail].rows.flatMap(row => row.points).find(point =>
                  !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z),
                )
                expect(invalid, JSON.stringify({ boat, angle, wind, edge, pullers, sail })).toBeUndefined()
              }
            }
          }
        }
      }
    }
  }, 15_000)
})
