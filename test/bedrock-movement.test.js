/* eslint-env mocha */
// Bedrock movement: prismarine-physics must construct and simulate a Bedrock player. Bedrock's data lacks the Java
// attribute/effect tables and Java feature flags, so the engine is edition-aware; these tests pin that it runs and that
// the shared collision resolver behaves correctly on Bedrock blocks (which do carry collision shapes): a player walks,
// jumps, is stopped by a wall, and auto-steps a slab (<= stepHeight). Movement-speed constants are Java-derived for now
// (tuning Bedrock cruise speed is a follow-up), so these assert behaviour/direction, not exact block/s values.
const assert = require('assert')
const { Physics, PlayerState } = require('prismarine-physics')
const { Vec3 } = require('vec3')

const version = 'bedrock_1.26.45'
const registry = require('prismarine-registry')(version)
const Block = require('prismarine-block')(registry)
const stone = new Block(registry.blocksByName.stone.id, 0, 0)
const air = new Block(registry.blocksByName.air.id, 0, 0)
const slab = registry.blocksByName.oak_slab ? new Block(registry.blocksByName.oak_slab.id, 0, 0) : null

function worldFrom (isSolidSlab) {
  return {
    getBlock (pos) {
      let b = air
      if (pos.y < 65) b = stone
      else if (isSolidSlab && isSolidSlab(pos)) b = isSolidSlab(pos) === 'slab' ? slab : stone
      b = b.position ? b : b
      b.position = new Vec3(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z))
      return b
    }
  }
}

function fakePlayer () {
  return {
    version,
    registry,
    entity: {
      position: new Vec3(0.5, 65, 0.5),
      velocity: new Vec3(0, 0, 0),
      onGround: true,
      isInWater: false,
      isInLava: false,
      isInWeb: false,
      isCollidedHorizontally: false,
      isCollidedVertically: false,
      elytraFlying: false,
      yaw: 0,
      pitch: 0,
      effects: {},
      attributes: {}
    },
    jumpTicks: 0,
    jumpQueued: false,
    fireworkRocketDuration: 0,
    inventory: { slots: new Array(46).fill(null) },
    game: { gameMode: 'survival' }
  }
}

function simulate (world, control, ticks, setup) {
  const bot = fakePlayer()
  if (setup) setup(bot)
  const physics = Physics(registry, world)
  const state = new PlayerState(bot, control)
  let maxY = bot.entity.position.y
  for (let i = 0; i < ticks; i++) {
    physics.simulatePlayer(state, world).apply(bot)
    maxY = Math.max(maxY, bot.entity.position.y)
  }
  return { bot, maxY }
}

const vine = new Block(registry.blocksByName.vine.id, 0, 0)

const noControl = { forward: false, back: false, left: false, right: false, jump: false, sprint: false, sneak: false }
const flat = worldFrom(null)

describe('bedrock physics', function () {
  it('constructs the engine and PlayerState on bedrock data', function () {
    assert.doesNotThrow(() => Physics(registry, flat))
    assert.doesNotThrow(() => new PlayerState(fakePlayer(), { ...noControl }))
  })

  it('walks forward on flat ground and stays grounded', function () {
    const { bot } = simulate(flat, { ...noControl, forward: true }, 20)
    const moved = Math.hypot(bot.entity.position.x - 0.5, bot.entity.position.z - 0.5)
    assert.ok(moved > 2, `should walk forward (moved ${moved.toFixed(2)} blocks)`)
    assert.strictEqual(bot.entity.onGround, true, 'should stay on the ground')
    assert.ok(Math.abs(bot.entity.position.y - 65) < 1e-6, 'y unchanged on flat ground')
  })

  it('walks and sprints on the ground at the speeds a Bedrock server steps a player at', function () {
    // 4.32 blocks a second walking and 5.61 sprinting, as on Java: a Bedrock Dedicated Server agrees with these
    // tick for tick. Measured at full speed (the average of the last 20 of 100 ticks).
    const terminal = (sprint) => {
      const bot = fakePlayer()
      const physics = Physics(registry, flat)
      const control = { ...noControl, forward: true, sprint }
      let last = bot.entity.position.clone(); let sum = 0
      for (let t = 0; t < 100; t++) {
        physics.simulatePlayer(new PlayerState(bot, control), flat).apply(bot)
        if (t >= 80) sum += bot.entity.position.distanceTo(last) * 20
        last = bot.entity.position.clone()
      }
      return sum / 20
    }
    const walk = terminal(false)
    const sprint = terminal(true)
    assert.ok(Math.abs(walk - 4.317) < 0.02, `walks at about 4.32 blocks a second (got ${walk.toFixed(3)})`)
    assert.ok(Math.abs(sprint - 5.612) < 0.02, `sprints at about 5.61 blocks a second (got ${sprint.toFixed(3)})`)
  })

  it('jumps to roughly vanilla height', function () {
    const { maxY } = simulate(flat, { ...noControl, jump: true }, 14, b => { b.jumpQueued = true })
    const dY = maxY - 65
    assert.ok(dY > 1.1 && dY < 1.4, `jump apex ~1.25 blocks (got ${dY.toFixed(3)})`)
  })

  it('is stopped by a two-block wall (no phasing)', function () {
    // wall occupies the forward (-z) side, floor(z) <= -1, y in [65,67)
    const wall = worldFrom(pos => (pos.y >= 65 && pos.y < 67 && Math.floor(pos.z) <= -1) ? 'stone' : false)
    const { bot } = simulate(wall, { ...noControl, forward: true }, 40)
    assert.ok(bot.entity.position.z > -0.5, `should stop at the wall, not pass it (z=${bot.entity.position.z.toFixed(2)})`)
    assert.ok(Math.abs(bot.entity.position.y - 65) < 1e-6, 'should not climb a full-height wall without jumping')
  })

  it('auto-steps up a slab (<= stepHeight)', function () {
    if (!slab) return this.skip()
    const stepped = worldFrom(pos => (pos.y >= 65 && pos.y < 66 && Math.floor(pos.z) <= -1) ? 'slab' : false)
    const { bot } = simulate(stepped, { ...noControl, forward: true }, 40)
    assert.ok(bot.entity.position.y > 65.4, `should step up onto the slab (y=${bot.entity.position.y.toFixed(2)})`)
    assert.ok(bot.entity.position.z < 0, 'should travel over the slab')
  })

  // A ladder, or another block to climb, five high in the player's own cell. Runs the keys of each leg
  // ([keys, ticks]), and returns how far the player moved up or down in every tick.
  function onLadder (legs, ladder = Block.fromProperties('ladder', { facing_direction: 2 }, 0)) {
    const world = worldFrom(null)
    const base = world.getBlock
    world.getBlock = pos => {
      const at = pos.floored()
      if (at.x !== 0 || at.z !== 0 || at.y < 65 || at.y >= 70) return base(pos)
      ladder.position = at
      return ladder
    }
    const bot = fakePlayer()
    const physics = Physics(registry, world)
    const steps = []
    for (const [keys, ticks] of legs) {
      const state = new PlayerState(bot, { ...noControl, ...keys })
      for (let t = 0; t < ticks; t++) {
        const before = state.pos.y
        physics.simulatePlayer(state, world).apply(bot)
        steps.push(Number((state.pos.y - before).toFixed(3)))
      }
    }
    return steps
  }

  // The steps are the ones a Bedrock Dedicated Server (1.26.70) had the player take for the same keys.
  it('climbs a ladder 0.2 a tick, and coasts on past its top', function () {
    const steps = onLadder([[{ jump: true }, 30]])
    assert.deepStrictEqual(steps.slice(0, 5), [0.42, 0.2, 0.2, 0.2, 0.2])
    const top = steps.indexOf(0.118)
    assert.ok(top > 20, `climbs to the top: ${steps}`)
    assert.ok(steps.slice(1, top).every(step => step === 0.2), `${steps}`)
    assert.deepStrictEqual(steps.slice(top, top + 3), [0.118, 0.037, -0.042])
  })

  it('stops on a ladder when it sneaks, and slides down 0.2 a tick when it lets go', function () {
    const steps = onLadder([[{ jump: true }, 10], [{ sneak: true }, 6], [{}, 6]])
    assert.deepStrictEqual(steps.slice(10), [0.118, 0.037, 0, 0, 0, 0, -0.078, -0.155, -0.2, -0.2, -0.2, -0.2])
  })

  it('goes up scaffolding 0.15 a tick, and up a vine as up a ladder', function () {
    const up = name => onLadder([[{ jump: true }, 10]], new Block(registry.blocksByName[name].id, 0, 0)).slice(1)
    assert.ok(up('scaffolding').every(step => step === 0.15), `${up('scaffolding')}`)
    assert.ok(up('vine').every(step => step === 0.2), `${up('vine')}`)
  })

  it('climbs a vine by jumping, with nothing to walk into', function () {
    // A column of vines hanging in the open: no block beside it to collide with, so only the jump lifts the player.
    const world = worldFrom(null)
    const base = world.getBlock
    world.getBlock = pos => {
      if (Math.floor(pos.x) === 0 && Math.floor(pos.z) === 0 && pos.y >= 65 && pos.y < 75) {
        vine.position = new Vec3(0, Math.floor(pos.y), 0)
        return vine
      }
      return base(pos)
    }
    const { bot } = simulate(world, { ...noControl, jump: true }, 30)
    assert.ok(bot.entity.position.y > 68, `the player rose up the vine: y ${bot.entity.position.y}`)
  })

  // A ladder on the far side of the player's own cell, with a trunk behind it: the ladder's plate is the
  // last 0.1875 of the cell, and forward (-z) walks into it.
  function ladderWorld () {
    const base = worldFrom(null)
    return {
      getBlock (pos) {
        const x = Math.floor(pos.x); const y = Math.floor(pos.y); const z = Math.floor(pos.z)
        if (x === 0 && y >= 65 && y < 75 && z === 0) {
          return { type: registry.blocksByName.ladder.id, name: 'ladder', position: new Vec3(x, y, z), shapes: [[0, 0, 0, 1, 1, 0.1875]], boundingBox: 'block', metadata: 0, getProperties: () => ({}) }
        }
        if (x === 0 && y >= 65 && y < 75 && z === -1) {
          stone.position = new Vec3(x, y, z)
          return stone
        }
        return base.getBlock(pos)
      }
    }
  }

  for (const [label, z] of [['standing on the plate', 0.4875], ['a hair into the plate', 0.4870]]) {
    it(`climbs a ladder it walks into from ${label}`, function () {
      const { bot } = simulate(ladderWorld(), { ...noControl, forward: true }, 40, b => { b.entity.position = new Vec3(0.5, 65, z) })
      assert.ok(bot.entity.position.y > 68, `the player went up the ladder: y ${bot.entity.position.y.toFixed(3)}, z ${bot.entity.position.z.toFixed(4)}`)
      assert.ok(bot.entity.position.z >= 0.4875 - 1e-7, `the player stays out of the plate: z ${bot.entity.position.z.toFixed(4)}`)
    })
  }

  // Java's rule that an open trapdoor right above a ladder is climbed like it doesn't hold on Bedrock: on a Bedrock
  // Dedicated Server (1.26.70) a player coming up a ladder rises a third of a block past it into the hatch, and falls
  // back, whichever way the hatch faces. It gets out by stepping onto the ladder's top, and jumping from there.
  it('does not climb an open trapdoor above a ladder', function () {
    const ladder = Block.fromProperties('ladder', { facing_direction: 2 }, 0)
    for (const name of ['trapdoor', 'spruce_trapdoor']) {
      for (const direction of [0, 1, 2, 3]) {
        const hatch = Block.fromProperties(name, { open_bit: 1, direction, upside_down_bit: 0 }, 0)
        const world = worldFrom(null)
        const base = world.getBlock
        world.getBlock = pos => {
          const at = pos.floored()
          if (at.x !== 0 || at.z !== 0 || at.y < 65 || at.y > 70) return base(pos)
          const b = at.y === 70 ? hatch : ladder
          b.position = at
          return b
        }
        const { maxY } = simulate(world, { ...noControl, jump: true }, 60)
        assert.ok(maxY > 70 && maxY < 70.4, `${name}, direction ${direction}: rose to ${maxY}`)
      }
    }
  })

  // On anything climbable a falling player is held to the ladder's slow descent, so one tick of falling tells climbable
  // from not.
  function fallThrough (name) {
    const block = new Block(registry.blocksByName[name].id, 0, 0)
    const world = worldFrom(null)
    const base = world.getBlock
    world.getBlock = pos => {
      const at = pos.floored()
      if (at.x !== 0 || at.z !== 0 || at.y < 65) return base(pos)
      block.position = at
      return block
    }
    const { bot } = simulate(world, noControl, 1, b => {
      b.entity.position = new Vec3(0.5, 70.5, 0.5)
      b.entity.velocity = new Vec3(0, -0.5, 0)
      b.entity.onGround = false
    })
    return bot.entity.velocity.y
  }

  // By Bedrock's own names: cave vines with berries are blocks of their own there, and the nether vines one block each.
  for (const name of ['ladder', 'vine', 'scaffolding', 'cave_vines', 'cave_vines_body_with_berries', 'cave_vines_head_with_berries', 'weeping_vines', 'twisting_vines']) {
    it(`holds a falling player on ${name}`, function () {
      assert.ok(fallThrough(name) > -0.3, `not climbable: vy ${fallThrough(name)}`)
    })
  }

  it('lets a player fall through a plant that is no vine', function () {
    assert.ok(fallThrough('short_grass') < -0.5, `vy ${fallThrough('short_grass')}`)
  })

  // How far past the end of a floor (z=0) a player sneaks north, over a row of a block level with that floor.
  function sneakPast (name, properties) {
    const beyond = name ? Block.fromProperties(name, properties, 0) : air
    const world = {
      getBlock (pos) {
        const at = pos.floored()
        const b = at.y === 64 && at.z >= 0 ? stone : at.y === 64 ? beyond : air
        b.position = at
        return b
      }
    }
    return -simulate(world, { ...noControl, forward: true, sneak: true }, 60).bot.entity.position.z
  }

  // As a Bedrock Dedicated Server (1.26.71) steps the player itself: held over open trapdoors and over low blocks
  // more than a step down, and let down a step of up to 0.5675.
  it('holds a sneaking player at an edge by the shapes under it', function () {
    const openTrapdoor = { direction: 1, open_bit: 1, upside_down_bit: 0 } // its plate at the east side
    for (const past of [sneakPast(null), sneakPast('white_carpet', {}), sneakPast('daylight_detector', { redstone_signal: 0 })]) {
      assert.ok(past > 0.2 && past <= 0.3, `held at the edge: ${past}`)
    }
    const past = sneakPast('spruce_trapdoor', openTrapdoor)
    assert.ok(past > 0.2 && past <= 0.3, `held at the open trapdoor: ${past}`)
    assert.ok(sneakPast('smooth_stone_slab', { 'minecraft:vertical_half': 'bottom' }) > 1, 'let down onto a slab')
    assert.ok(sneakPast('magma', {}) > 1, 'let on over a floor of magma')
  })

  // Scaffolding three blocks high under the player's column and the ones north of it.
  const scaffolding = new Block(registry.blocksByName.scaffolding.id, 0, 0)
  const scaffold = {
    getBlock (pos) {
      const at = pos.floored()
      const b = at.y < 65 ? stone : at.y < 68 && at.x === 0 && at.z <= 0 && at.z > -4 ? scaffolding : air
      b.position = at
      return b
    }
  }
  const onTop = b => { b.entity.position = new Vec3(0.5, 68, 0.5) }

  it('stands on top of scaffolding, and walks along it', function () {
    const still = simulate(scaffold, { ...noControl }, 40, onTop).bot.entity
    assert.strictEqual(still.position.y, 68)
    assert.strictEqual(still.onGround, true)
    const walked = simulate(scaffold, { ...noControl, forward: true }, 20, onTop).bot.entity
    assert.ok(walked.position.z < -1, `walks (z=${walked.position.z.toFixed(2)})`)
    assert.strictEqual(walked.position.y, 68)
  })

  // Watched on a Bedrock Dedicated Server (1.26.71): it takes the player down 0.15 a tick.
  it('climbs down through scaffolding by sneaking', function () {
    const down = simulate(scaffold, { ...noControl, sneak: true }, 11, onTop).bot.entity.position.y
    assert.ok(down < 66.6 && down > 66.3, `y=${down.toFixed(2)}`)
    assert.strictEqual(simulate(scaffold, { ...noControl, sneak: true }, 40, onTop).bot.entity.position.y, 65)
  })

  it('lands on top of scaffolding', function () {
    const { bot } = simulate(scaffold, { ...noControl }, 40, b => { b.entity.position = new Vec3(0.5, 70, 0.5); b.entity.onGround = false })
    assert.strictEqual(bot.entity.position.y, 68)
  })
})
