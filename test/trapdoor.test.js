/* eslint-env mocha */

const { Physics, PlayerState } = require('prismarine-physics')
const { Vec3 } = require('vec3')
const expect = require('expect')

// An open trapdoor right above a ladder that faces the same way is climbed like the ladder (since 1.9). The player
// is in the trapdoor's cell, above the hatch and off the ground, holding jump: on something climbable jump climbs
// (climbUsingJump), anywhere else the player falls.
function climbVy (version, trapdoorName, { open = true, trapdoorFacing = 'north', ladderFacing = 'north' } = {}) {
  const mcData = require('minecraft-data')(version)
  const Block = require('prismarine-block')(version)
  const world = {
    getBlock: (pos) => {
      pos = pos.floored()
      let b
      if (pos.x === 0 && pos.z === 0 && pos.y === 60) b = Block.fromProperties('ladder', { facing: ladderFacing, waterlogged: false }, 0)
      else if (pos.x === 0 && pos.z === 0 && pos.y === 61) b = Block.fromProperties(trapdoorName, { facing: trapdoorFacing, open, half: 'bottom', powered: false, waterlogged: false }, 0)
      else b = new Block(pos.y < 60 ? mcData.blocksByName.stone.id : mcData.blocksByName.air.id, 0, 0)
      b.position = pos
      return b
    }
  }
  const physics = Physics(mcData, world)
  const player = {
    entity: {
      position: new Vec3(0.5, 61.5, 0.5),
      velocity: new Vec3(0, 0, 0),
      onGround: false,
      isInWater: false,
      isInLava: false,
      isInWeb: false,
      isCollidedHorizontally: false,
      isCollidedVertically: false,
      elytraFlying: false,
      yaw: 0,
      pitch: 0,
      effects: {}
    },
    jumpTicks: 0,
    jumpQueued: false,
    fireworkRocketDuration: 0,
    version,
    inventory: { slots: [] }
  }
  const controls = { forward: false, back: false, left: false, right: false, jump: true, sprint: false, sneak: false }
  physics.simulatePlayer(new PlayerState(player, controls), world).apply(player)
  return player.entity.velocity.y
}

describe('Trapdoor above a ladder', () => {
  // 1.20 had bamboo trapdoors the old list left out; 1.21 added the copper ones, and the rule's version list
  // stopped at 1.20
  for (const version of ['1.20.4', '1.21.4', '26.1']) {
    describe(version, () => {
      const mcData = require('minecraft-data')(version)
      for (const { name } of mcData.blocksArray.filter(block => block.name.endsWith('_trapdoor'))) {
        it(`climbs an open ${name} above a ladder facing the same way`, () => {
          expect(climbVy(version, name)).toBeGreaterThan(0)
        })
      }

      it('does not climb a closed trapdoor', () => {
        expect(climbVy(version, 'oak_trapdoor', { open: false })).toBeLessThan(0)
      })

      it('does not climb a trapdoor facing another way than the ladder', () => {
        expect(climbVy(version, 'oak_trapdoor', { trapdoorFacing: 'south' })).toBeLessThan(0)
      })
    })
  }
})
