const Vec3 = require('vec3').Vec3
const AABB = require('./lib/aabb')
const math = require('./lib/math')
const features = require('./lib/features')
const attribute = require('./lib/attribute')

function makeSupportFeature (mcData) {
  return feature => features.some(({ name, versions }) => name === feature && versions.includes(mcData.version.majorVersion))
}

function Physics (mcData, world) {
  const supportFeature = makeSupportFeature(mcData)
  const blocksByName = mcData.blocksByName
  // Bedrock edition: prismarine-registry reports type 'bedrock' (Java is 'pc'). Bedrock's data lacks the Java-only
  // attribute table and Java feature flags, so a few constructor reads need edition-aware fallbacks.
  const isBedrock = mcData.type === 'bedrock'

  // Minecraft 1.21.2 moved the block step-on callback (SlimeBlock.stepOn, via applyEffectsFromBlocks) to run AFTER
  // LivingEntity.travel applies gravity and drag, instead of inside Entity.move before travel. The slime multiplier reads
  // vel.y, so the timing changes the result: keep the pre-travel call for older versions and a post-travel one from 1.21.2.
  const slimeStepOnAfterTravel = mcData.version['>=']('1.21.2')
  // Since 1.20 the game keeps the block the player stands on (Entity.checkSupportingBlock) and reads the blocks
  // under the player in its column (Entity.getOnPos)
  const supportingBlocks = mcData.version['>=']('1.20')
  const fenceIds = new Set(mcData.blocksArray.filter(b => /_fence$/.test(b.name)).map(b => b.id))
  const wallOrGateIds = new Set(mcData.blocksArray.filter(b => /_wall$|_fence_gate$/.test(b.name)).map(b => b.id))

  // Block Slipperiness
  // https://www.mcpk.wiki/w/index.php?title=Slipperiness
  const blockSlipperiness = {}
  const slimeBlockId = blocksByName.slime_block ? blocksByName.slime_block.id : blocksByName.slime.id
  blockSlipperiness[slimeBlockId] = 0.8
  blockSlipperiness[blocksByName.ice.id] = 0.98
  blockSlipperiness[blocksByName.packed_ice.id] = 0.98
  if (blocksByName.brittle_ice) blockSlipperiness[blocksByName.brittle_ice.id] = 0.98
  if (blocksByName.frosted_ice) { // 1.9+
    blockSlipperiness[blocksByName.frosted_ice.id] = 0.98
  }
  if (blocksByName.blue_ice) { // 1.13+
    blockSlipperiness[blocksByName.blue_ice.id] = 0.989
  }

  // Block ids
  const soulsandId = blocksByName.soul_sand.id
  const honeyblockId = blocksByName.honey_block ? blocksByName.honey_block.id : -1 // 1.15+
  const webId = blocksByName.cobweb ? blocksByName.cobweb.id : blocksByName.web.id
  const waterIds = [blocksByName.water.id, blocksByName.flowing_water ? blocksByName.flowing_water.id : -1]
  const lavaIds = [blocksByName.lava.id, blocksByName.flowing_lava ? blocksByName.flowing_lava.id : -1]
  const ladderId = blocksByName.ladder.id
  const vineId = blocksByName.vine.id
  const scaffoldingId = blocksByName.scaffolding ? blocksByName.scaffolding.id : -1 // 1.14+
  // The other vines a Bedrock player climbs. Cave vines with berries are blocks of their own there.
  const bedrockVineIds = new Set()
  if (isBedrock) {
    for (const name of ['cave_vines', 'cave_vines_body_with_berries', 'cave_vines_head_with_berries', 'weeping_vines', 'twisting_vines']) {
      if (blocksByName[name]) bedrockVineIds.add(blocksByName[name].id)
    }
  }

  const trapdoorIds = new Set()
  if (blocksByName.trapdoor) { trapdoorIds.add(blocksByName.trapdoor.id) } // wooden, before 1.13
  if (blocksByName.iron_trapdoor) { trapdoorIds.add(blocksByName.iron_trapdoor.id) } // 1.8+
  if (blocksByName.acacia_trapdoor) { trapdoorIds.add(blocksByName.acacia_trapdoor.id) } // 1.13+
  if (blocksByName.birch_trapdoor) { trapdoorIds.add(blocksByName.birch_trapdoor.id) } // 1.13+
  if (blocksByName.jungle_trapdoor) { trapdoorIds.add(blocksByName.jungle_trapdoor.id) } // 1.13+
  if (blocksByName.oak_trapdoor) { trapdoorIds.add(blocksByName.oak_trapdoor.id) } // 1.13+
  if (blocksByName.dark_oak_trapdoor) { trapdoorIds.add(blocksByName.dark_oak_trapdoor.id) } // 1.13+
  if (blocksByName.spruce_trapdoor) { trapdoorIds.add(blocksByName.spruce_trapdoor.id) } // 1.13+
  if (blocksByName.crimson_trapdoor) { trapdoorIds.add(blocksByName.crimson_trapdoor.id) } // 1.16+
  if (blocksByName.warped_trapdoor) { trapdoorIds.add(blocksByName.warped_trapdoor.id) } // 1.16+
  if (blocksByName.mangrove_trapdoor) { trapdoorIds.add(blocksByName.mangrove_trapdoor.id) } // 1.19+
  if (blocksByName.cherry_trapdoor) { trapdoorIds.add(blocksByName.cherry_trapdoor.id) } // 1.20+
  if (blocksByName.bamboo_trapdoor) { trapdoorIds.add(blocksByName.bamboo_trapdoor.id) } // 1.20+
  if (blocksByName.pale_oak_trapdoor) { trapdoorIds.add(blocksByName.pale_oak_trapdoor.id) } // 1.21.4+
  if (blocksByName.poplar_trapdoor) { trapdoorIds.add(blocksByName.poplar_trapdoor.id) } // 26.4+
  for (const age of ['', 'exposed_', 'weathered_', 'oxidized_']) { // copper, waxed or not, 1.21+
    const copper = blocksByName[`${age}copper_trapdoor`]
    const waxed = blocksByName[`waxed_${age}copper_trapdoor`]
    if (copper) { trapdoorIds.add(copper.id) }
    if (waxed) { trapdoorIds.add(waxed.id) }
  }

  const waterLike = new Set()
  if (blocksByName.seagrass) waterLike.add(blocksByName.seagrass.id) // 1.13+
  if (blocksByName.tall_seagrass) waterLike.add(blocksByName.tall_seagrass.id) // 1.13+
  if (blocksByName.kelp) waterLike.add(blocksByName.kelp.id) // 1.13+
  if (blocksByName.kelp_plant) waterLike.add(blocksByName.kelp_plant.id) // 1.13+
  const bubblecolumnId = blocksByName.bubble_column ? blocksByName.bubble_column.id : -1 // 1.13+
  if (blocksByName.bubble_column) waterLike.add(bubblecolumnId)

  const physics = {
    gravity: 0.08, // blocks/tick^2 https://minecraft.gamepedia.com/Entity#Motion_of_entities
    airdrag: Math.fround(1 - 0.02), // actually (1 - drag)
    yawSpeed: 3.0,
    pitchSpeed: 3.0,
    playerSpeed: 0.1,
    sprintSpeed: 0.3,
    minorCollisionAngle: Math.fround(0.13962634), // LocalPlayer.MINOR_COLLISION_ANGLE_THRESHOLD_RADIAN (8 degrees)
    sneakSpeed: 0.3,
    stepHeight: 0.6, // how much height can the bot step on without jump
    negligeableVelocity: 0.003, // actually 0.005 for 1.8, but seems fine
    soulsandSpeed: 0.4,
    honeyblockSpeed: 0.4,
    honeyblockJumpSpeed: 0.5,
    ladderMaxSpeed: 0.15,
    ladderClimbSpeed: 0.2,
    playerHalfWidth: 0.3,
    playerHeight: 1.8,
    waterInertia: 0.8,
    lavaInertia: 0.5,
    liquidAcceleration: 0.02,
    airborneInertia: 0.91,
    airborneAcceleration: 0.02,
    defaultSlipperiness: 0.6,
    outOfLiquidImpulse: 0.3,
    fluidJumpThreshold: 0.4, // LivingEntity.getFluidJumpThreshold for a standing player
    autojumpCooldown: 10, // ticks (0.5s)
    bubbleColumnSurfaceDrag: {
      down: 0.03,
      maxDown: -0.9,
      up: 0.1,
      maxUp: 1.8
    },
    bubbleColumnDrag: {
      down: 0.03,
      maxDown: -0.3,
      up: 0.06,
      maxUp: 0.7
    },
    slowFalling: 0.125,
    // Java exposes the movement-speed attribute name in mcData; Bedrock has no attribute table, so use its resource id.
    movementSpeedAttribute: mcData.attributesByName?.movementSpeed?.resource ?? 'minecraft:movement',
    movementEfficiencyAttribute: mcData.attributesByName?.movementEfficiency?.resource, // 1.21 and later
    sprintingUUID: '662a6b8d-da3e-4c1c-8813-96ea6097278d', // SPEED_MODIFIER_SPRINTING_UUID is from LivingEntity.java
    sprintingId: 'minecraft:sprinting' // 1.21+: modifiers have ids in place of UUIDs (SPEED_MODIFIER_SPRINTING_ID)
  }

  if (supportFeature('independentLiquidGravity')) {
    physics.waterGravity = 0.02
    physics.lavaGravity = 0.02
  } else if (supportFeature('proportionalLiquidGravity')) {
    physics.waterGravity = physics.gravity / 16
    physics.lavaGravity = physics.gravity / 4
  } else if (isBedrock) {
    // Bedrock uses independent liquid gravity (not derived from air gravity).
    physics.waterGravity = 0.02
    physics.lavaGravity = 0.02
  } else {
    throw new Error('No liquid gravity settings, have you made sure the liquid gravity features are up to date?')
  }

  // Bedrock walks and sprints on the ground at Java's speeds (playerSpeed 0.1, sprinting 30% more): with these a
  // Bedrock Dedicated Server (1.26.60), which steps the player itself from each tick's keys, sends no correction
  // over 100 ticks of walking or of sprinting on flat ground. With slower walking (2.75 blocks a second) and faster
  // sprinting it had the player ahead of the bot and put the bot forward over half a block about once a second.

  function getPlayerBB (pos) {
    const w = physics.playerHalfWidth
    return new AABB(-w, 0, -w, w, physics.playerHeight, w).offset(pos.x, pos.y, pos.z)
  }

  function setPositionToBB (bb, pos) {
    pos.x = bb.minX + physics.playerHalfWidth
    pos.y = bb.minY
    pos.z = bb.minZ + physics.playerHalfWidth
  }

  // `player`, a PlayerState, is given for what holds up that player: see the scaffolding below.
  function getSurroundingBBs (world, queryBB, player = null) {
    const surroundingBBs = []
    const cursor = new Vec3(0, 0, 0)
    for (cursor.y = Math.floor(queryBB.minY) - 1; cursor.y <= Math.floor(queryBB.maxY); cursor.y++) {
      for (cursor.z = Math.floor(queryBB.minZ); cursor.z <= Math.floor(queryBB.maxZ); cursor.z++) {
        for (cursor.x = Math.floor(queryBB.minX); cursor.x <= Math.floor(queryBB.maxX); cursor.x++) {
          const block = world.getBlock(cursor)
          if (block) {
            const blockPos = block.position
            for (const shape of block.shapes) {
              const blockBB = new AABB(shape[0], shape[1], shape[2], shape[3], shape[4], shape[5])
              blockBB.offset(blockPos.x, blockPos.y, blockPos.z)
              surroundingBBs.push(blockBB)
            }
            // Scaffolding is open to a player inside it and holds up one who stands on top, until that player sneaks to
            // climb down. Java's data gives it a shape; Bedrock's gives it none, since it depends on the player.
            if (isBedrock && player && block.type === scaffoldingId && !player.control.sneak && player.pos.y >= blockPos.y + 1 - 1e-5) {
              surroundingBBs.push(new AABB(0, 0.875, 0, 1, 1, 1).offset(blockPos.x, blockPos.y, blockPos.z))
            }
          }
        }
      }
    }
    return surroundingBBs
  }

  physics.adjustPositionHeight = (pos) => {
    const playerBB = getPlayerBB(pos)
    const queryBB = playerBB.clone().extend(0, -1, 0)
    const surroundingBBs = getSurroundingBBs(world, queryBB)

    let dy = -1
    for (const blockBB of surroundingBBs) {
      dy = blockBB.computeOffsetY(playerBB, dy)
    }
    pos.y += dy
  }

  // How far into the side of a block box a Bedrock player may be found and still be set back on its face.
  const SIDE_SETTLE = 0.01

  // A Bedrock player whose box is a hair into the side of a block box, where the server or rounding left it, is set
  // back on that face. The collision passes stop a box only at a face it has not yet crossed, so a player left inside
  // a box would pass on through it and catch on the boxes above: walking into a ladder's plate it would slide to the
  // wall behind and wedge there, where it should collide with the plate and climb.
  function settleOutOfSides (world, pos) {
    for (const axis of ['x', 'z']) {
      const playerBB = getPlayerBB(pos)
      for (const blockBB of getSurroundingBBs(world, playerBB)) {
        if (!blockBB.intersects(playerBB)) continue
        const overlapY = Math.min(playerBB.maxY, blockBB.maxY) - Math.max(playerBB.minY, blockBB.minY)
        const other = axis === 'x' ? 'Z' : 'X'
        const overlapOther = Math.min(playerBB['max' + other], blockBB['max' + other]) - Math.max(playerBB['min' + other], blockBB['min' + other])
        if (overlapY <= SIDE_SETTLE || overlapOther <= SIDE_SETTLE) continue
        const A = axis.toUpperCase()
        const intoMax = playerBB['max' + A] - blockBB['min' + A] // the player's far side is in the box's near face
        const intoMin = blockBB['max' + A] - playerBB['min' + A] // the player's near side is in the box's far face
        let shift = 0
        if (intoMax > 0 && intoMax <= SIDE_SETTLE && intoMax < intoMin) shift = -intoMax
        else if (intoMin > 0 && intoMin <= SIDE_SETTLE && intoMin < intoMax) shift = intoMin
        if (shift === 0) continue
        const moved = playerBB.clone().offset(axis === 'x' ? shift : 0, 0, axis === 'z' ? shift : 0)
        if (getSurroundingBBs(world, moved).some(bb => bb.intersects(moved) && !bb.intersects(playerBB))) continue
        pos[axis] += shift
        break
      }
    }
  }

  // How far down a sneaking player looks for something to stand on past an edge: as far as it steps down
  const sneakDrop = supportFeature('sneakLooksOneBlockDown') ? 1 : physics.stepHeight

  // Player.canFallAtLeast: whether a player moved by dx, dz would have nothing under it. What counts is the shapes under
  // its footprint, not the cells they are in: an open trapdoor holds a player up only over its thin plate.
  function canFallFrom (world, pos, dx, dz, drop = sneakDrop) {
    const under = getPlayerBB(pos).offset(dx, 0, dz).contract(1e-7, 0, 1e-7)
    under.maxY = pos.y
    under.minY = pos.y - drop - 1e-7
    return !getSurroundingBBs(world, under).some(blockBB => blockBB.intersects(under))
  }

  const sneakHoldsJustOffEdge = supportFeature('sneakHoldsJustOffEdge')
  const sneakLetsJumpsGo = supportFeature('sneakLetsJumpsGo')
  // Player.maybeBackOffFromEdge: is this player one that sneaking stops at an edge? One that stands, and since 1.16
  // (Player.isAboveGround) one that has just stepped off, over ground still within a step of where it stood.
  function sneakHolds (entity, world, dy) {
    if (!entity.control.sneak || (sneakLetsJumpsGo && dy > 0)) return false
    if (entity.onGround) return true
    if (!sneakHoldsJustOffEdge || entity.flying) return false
    const drop = sneakDrop - (entity.fallDistance ?? 0)
    return drop > 0 && !canFallFrom(world, entity.pos, 0, 0, drop)
  }

  function moveEntity (entity, world, dx, dy, dz) {
    const vel = entity.vel
    const pos = entity.pos

    if (isBedrock) settleOutOfSides(world, pos)

    if (entity.isInWeb) {
      dx *= 0.25
      dy *= 0.05
      dz *= 0.25
      vel.x = 0
      vel.y = 0
      vel.z = 0
      entity.isInWeb = false
      entity.fallDistance = 0
    }

    let oldVelX = dx
    const oldVelY = dy
    let oldVelZ = dz

    if (sneakHolds(entity, world, dy)) {
      const step = 0.05

      for (; dx !== 0 && canFallFrom(world, pos, dx, 0); oldVelX = dx) {
        if (dx < step && dx >= -step) dx = 0
        else if (dx > 0) dx -= step
        else dx += step
      }

      for (; dz !== 0 && canFallFrom(world, pos, 0, dz); oldVelZ = dz) {
        if (dz < step && dz >= -step) dz = 0
        else if (dz > 0) dz -= step
        else dz += step
      }

      while (dx !== 0 && dz !== 0 && canFallFrom(world, pos, dx, dz)) {
        if (dx < step && dx >= -step) dx = 0
        else if (dx > 0) dx -= step
        else dx += step

        if (dz < step && dz >= -step) dz = 0
        else if (dz > 0) dz -= step
        else dz += step

        oldVelX = dx
        oldVelZ = dz
      }
    }

    let playerBB = getPlayerBB(pos)
    const queryBB = playerBB.clone().extend(dx, dy, dz)
    const surroundingBBs = getSurroundingBBs(world, queryBB, entity)
    const oldBB = playerBB.clone()

    for (const blockBB of surroundingBBs) {
      dy = blockBB.computeOffsetY(playerBB, dy)
    }
    playerBB.offset(0, dy, 0)

    for (const blockBB of surroundingBBs) {
      dx = blockBB.computeOffsetX(playerBB, dx)
    }
    playerBB.offset(dx, 0, 0)

    for (const blockBB of surroundingBBs) {
      dz = blockBB.computeOffsetZ(playerBB, dz)
    }
    playerBB.offset(0, 0, dz)

    // Step on block if height < stepHeight
    if (physics.stepHeight > 0 &&
      (entity.onGround || (dy !== oldVelY && oldVelY < 0)) &&
      (dx !== oldVelX || dz !== oldVelZ)) {
      const oldVelXCol = dx
      const oldVelYCol = dy
      const oldVelZCol = dz
      const oldBBCol = playerBB.clone()

      dy = physics.stepHeight
      const queryBB = oldBB.clone().extend(oldVelX, dy, oldVelZ)
      const surroundingBBs = getSurroundingBBs(world, queryBB, entity)

      const BB1 = oldBB.clone()
      const BB2 = oldBB.clone()
      const BB_XZ = BB1.clone().extend(oldVelX, 0, oldVelZ)

      let dy1 = dy
      let dy2 = dy
      for (const blockBB of surroundingBBs) {
        dy1 = blockBB.computeOffsetY(BB_XZ, dy1)
        dy2 = blockBB.computeOffsetY(BB2, dy2)
      }
      BB1.offset(0, dy1, 0)
      BB2.offset(0, dy2, 0)

      let dx1 = oldVelX
      let dx2 = oldVelX
      for (const blockBB of surroundingBBs) {
        dx1 = blockBB.computeOffsetX(BB1, dx1)
        dx2 = blockBB.computeOffsetX(BB2, dx2)
      }
      BB1.offset(dx1, 0, 0)
      BB2.offset(dx2, 0, 0)

      let dz1 = oldVelZ
      let dz2 = oldVelZ
      for (const blockBB of surroundingBBs) {
        dz1 = blockBB.computeOffsetZ(BB1, dz1)
        dz2 = blockBB.computeOffsetZ(BB2, dz2)
      }
      BB1.offset(0, 0, dz1)
      BB2.offset(0, 0, dz2)

      const norm1 = dx1 * dx1 + dz1 * dz1
      const norm2 = dx2 * dx2 + dz2 * dz2

      if (norm1 > norm2) {
        dx = dx1
        dy = -dy1
        dz = dz1
        playerBB = BB1
      } else {
        dx = dx2
        dy = -dy2
        dz = dz2
        playerBB = BB2
      }

      for (const blockBB of surroundingBBs) {
        dy = blockBB.computeOffsetY(playerBB, dy)
      }
      playerBB.offset(0, dy, 0)

      if (oldVelXCol * oldVelXCol + oldVelZCol * oldVelZCol >= dx * dx + dz * dz) {
        dx = oldVelXCol
        dy = oldVelYCol
        dz = oldVelZCol
        playerBB = oldBBCol
      }
    }

    // Update flags
    setPositionToBB(playerBB, pos)
    entity.isCollidedHorizontally = dx !== oldVelX || dz !== oldVelZ
    entity.minorHorizontalCollision = entity.isCollidedHorizontally && isHorizontalCollisionMinor(entity, dx, dz)
    entity.isCollidedVertically = dy !== oldVelY
    entity.onGround = entity.isCollidedVertically && oldVelY < 0
    // Entity.checkFallDamage: how far the player has fallen since it last stood, climbed or swam
    if (entity.onGround || entity.isInWater) entity.fallDistance = 0
    else if (dy < 0) entity.fallDistance = (entity.fallDistance ?? 0) - dy
    entity.supportingBlockPos = supportingBlocks && entity.onGround ? findSupportingBlock(world, playerBB, pos, dx, dz) : null

    const blockAtFeet = world.getBlock(pos.offset(0, -0.2, 0))

    if (dx !== oldVelX) vel.x = 0
    if (dz !== oldVelZ) vel.z = 0
    if (dy !== oldVelY) {
      if (blockAtFeet && blockAtFeet.type === slimeBlockId && !entity.control.sneak) {
        vel.y = -vel.y
      } else {
        vel.y = 0
      }
    }

    // Before 1.21.2 the game runs SlimeBlock.stepOn here inside Entity.move - after the landing/bounce sets vel.y but
    // before LivingEntity.travel applies gravity and drag, so the multiplier reads the bounced vel.y. From 1.21.2 the
    // callback moved to after travel (slimeStepOnAfterTravel), so for those versions it is applied at the end of the land
    // branch instead of here.
    if (!slimeStepOnAfterTravel) applyStepOn(entity, world)

    // Finally, apply block collisions (web, soulsand...)
    playerBB.contract(0.001, 0.001, 0.001)
    const cursor = new Vec3(0, 0, 0)
    for (cursor.y = Math.floor(playerBB.minY); cursor.y <= Math.floor(playerBB.maxY); cursor.y++) {
      for (cursor.z = Math.floor(playerBB.minZ); cursor.z <= Math.floor(playerBB.maxZ); cursor.z++) {
        for (cursor.x = Math.floor(playerBB.minX); cursor.x <= Math.floor(playerBB.maxX); cursor.x++) {
          const block = world.getBlock(cursor)
          if (block) {
            if (supportFeature('velocityBlocksOnCollision')) {
              if (block.type === soulsandId) {
                vel.x *= physics.soulsandSpeed
                vel.z *= physics.soulsandSpeed
              } else if (block.type === honeyblockId) {
                vel.x *= physics.honeyblockSpeed
                vel.z *= physics.honeyblockSpeed
              }
            }
            if (block.type === webId) {
              entity.isInWeb = true
            } else if (block.type === bubblecolumnId) {
              const down = !block.metadata
              const aboveBlock = world.getBlock(cursor.offset(0, 1, 0))
              const bubbleDrag = (aboveBlock && aboveBlock.type === 0 /* air */) ? physics.bubbleColumnSurfaceDrag : physics.bubbleColumnDrag
              if (down) {
                vel.y = Math.max(bubbleDrag.maxDown, vel.y - bubbleDrag.down)
              } else {
                vel.y = Math.min(bubbleDrag.maxUp, vel.y + bubbleDrag.up)
              }
            }
          }
        }
      }
    }
    if (supportFeature('velocityBlocksOnTop')) {
      // Entity.getBlockSpeedFactor, applied at the end of every move: the block at the feet, or,
      // when that one has no factor and is not water or a bubble column, the block the player
      // stands on (soul sand, honey)
      const speedFactor = blockSpeedFactor(world, entity)
      vel.x *= speedFactor
      vel.z *= speedFactor
    }
  }

  // Entity.checkSupportingBlock: among the blocks touching the underside of the box, the one
  // closest to the player; it is what the game treats as the block the player stands on. When
  // nothing is under the box after the move (the player just walked off an edge but the y
  // collision still held it), the game looks under where the box was before the horizontal move.
  function findSupportingBlock (world, playerBB, pos, dx, dz) {
    const underside = new AABB(playerBB.minX, playerBB.minY - 1e-6, playerBB.minZ, playerBB.maxX, playerBB.minY, playerBB.maxZ)
    return findSupportingBlockIn(world, underside, pos) ?? findSupportingBlockIn(world, underside.offset(-dx, 0, -dz), pos)
  }

  function findSupportingBlockIn (world, underside, pos) {
    let best = null
    let bestDist = Infinity
    const cursor = new Vec3(0, 0, 0)
    for (cursor.y = Math.floor(underside.minY); cursor.y <= Math.floor(underside.maxY); cursor.y++) {
      for (cursor.z = Math.floor(underside.minZ); cursor.z <= Math.floor(underside.maxZ); cursor.z++) {
        for (cursor.x = Math.floor(underside.minX); cursor.x <= Math.floor(underside.maxX); cursor.x++) {
          const block = world.getBlock(cursor)
          if (!block || !block.shapes) continue
          for (const shape of block.shapes) {
            const blockBB = new AABB(shape[0], shape[1], shape[2], shape[3], shape[4], shape[5]).offset(cursor.x, cursor.y, cursor.z)
            if (!blockBB.intersects(underside)) continue
            const dist = (cursor.x + 0.5 - pos.x) ** 2 + (cursor.y + 0.5 - pos.y) ** 2 + (cursor.z + 0.5 - pos.z) ** 2
            if (dist < bestDist) {
              bestDist = dist
              best = cursor.clone()
            }
            break
          }
        }
      }
    }
    return best
  }

  // Entity.getOnPos(offset): the block `offset` below the feet, in the supporting block's column when there is one
  // (a carpet's speed comes from the soul sand under it). Under a fence (offsets up to 0.5), a wall or a fence gate
  // it is the supporting block itself.
  function getOnPos (entity, world, offset) {
    const support = entity.supportingBlockPos
    if (!support) return entity.pos.offset(0, -offset, 0).floored()
    if (offset <= 1e-5) return support
    const block = world.getBlock(support)
    if (block && ((offset <= 0.5 && fenceIds.has(block.type)) || wallOrGateIds.has(block.type))) return support
    return new Vec3(support.x, Math.floor(entity.pos.y - offset), support.z)
  }

  function blockSpeedFactorOf (block) {
    if (!block) return 1
    if (block.type === soulsandId) return physics.soulsandSpeed
    if (block.type === honeyblockId) return physics.honeyblockSpeed
    return 1
  }

  function blockSpeedFactor (world, entity) {
    const here = world.getBlock(entity.pos.floored())
    let factor = blockSpeedFactorOf(here)
    if (factor === 1 && !(here && (waterIds.includes(here.type) || here.type === bubblecolumnId))) {
      factor = blockSpeedFactorOf(world.getBlock(getOnPos(entity, world, 0.500001)))
    }
    // LivingEntity.getBlockSpeedFactor (1.21 and later): the player's movement efficiency, which Soul Speed boots set
    // to 1 on soul sand, takes that much of the slowing away
    const efficiency = entity.attributes?.[physics.movementEfficiencyAttribute]
    return efficiency ? factor + (1 - factor) * attribute.getAttributeValue(efficiency) : factor
  }

  // Entity.getBlockJumpFactor: the block at the feet, else the block under them
  function blockJumpFactor (world, entity) {
    const jumpFactorOf = (block) => block && block.type === honeyblockId ? physics.honeyblockJumpSpeed : 1
    const factor = jumpFactorOf(world.getBlock(entity.pos.floored()))
    return factor !== 1 ? factor : jumpFactorOf(world.getBlock(getOnPos(entity, world, 0.500001)))
  }

  // SlimeBlock.stepOn: standing on slime scales the horizontal velocity by 0.4 + |vy| * 0.2 while |vy| < 0.1, unless
  // sneaking. It reads whatever vel.y is at the point it runs - the bounced value before travel (pre-1.21.2) or the
  // post-gravity value after travel (1.21.2+); the callers gate that on slimeStepOnAfterTravel.
  function applyStepOn (entity, world) {
    if (!supportFeature('velocityBlocksOnTop') || !entity.onGround || entity.control.sneak) return
    const onBlock = world.getBlock(getOnPos(entity, world, 0.2))
    if (onBlock && onBlock.type === slimeBlockId && Math.abs(entity.vel.y) < 0.1) {
      const scale = 0.4 + Math.abs(entity.vel.y) * 0.2
      entity.vel.x *= scale
      entity.vel.z *= scale
    }
  }

  function getLookingVector (entity) {
    // given a yaw pitch, we need the looking vector

    // yaw is right handed rotation about y (up) starting from -z (north)
    // pitch is -90 looking down, 90 looking up, 0 looking at horizon
    // lets get its coordinate system.
    // let x' = -z (north)
    // let y' = -x (west)
    // let z' = y (up)

    // the non normalized looking vector in x', y', z' space is
    // x' is cos(yaw)
    // y' is sin(yaw)
    // z' is tan(pitch)

    // substituting back in x, y, z, we get the looking vector in the normal x, y, z space
    // -z = cos(yaw) => z = -cos(yaw)
    // -x = sin(yaw) => x = -sin(yaw)
    // y = tan(pitch)

    // normalizing the vectors, we divide each by |sqrt(x*x + y*y + z*z)|
    // x*x + z*z = sin^2 + cos^2 = 1
    // so |sqrt(xx+yy+zz)| = |sqrt(1+tan^2(pitch))|
    //     = |sqrt(1+sin^2(pitch)/cos^2(pitch))|
    //     = |sqrt((cos^2+sin^2)/cos^2(pitch))|
    //     = |sqrt(1/cos^2(pitch))|
    //     = |+/- 1/cos(pitch)|
    //     = 1/cos(pitch) since pitch in [-90, 90]

    // the looking vector is therefore
    // x = -sin(yaw) * cos(pitch)
    // y = tan(pitch) * cos(pitch) = sin(pitch)
    // z = -cos(yaw) * cos(pitch)

    const yaw = entity.yaw
    const pitch = entity.pitch
    const sinYaw = Math.sin(yaw)
    const cosYaw = Math.cos(yaw)
    const sinPitch = Math.sin(pitch)
    const cosPitch = Math.cos(pitch)
    const lookX = -sinYaw * cosPitch
    const lookY = sinPitch
    const lookZ = -cosYaw * cosPitch
    const lookDir = new Vec3(lookX, lookY, lookZ)
    return {
      yaw,
      pitch,
      sinYaw,
      cosYaw,
      sinPitch,
      cosPitch,
      lookX,
      lookY,
      lookZ,
      lookDir
    }
  }

  // The single input-to-world transform LocalPlayer uses: a (strafe, forward) impulse becomes a world direction under the
  // entity's yaw. applyHeading and isHorizontalCollisionMinor MUST share it so their conventions cannot drift (the strafe
  // sign in particular): x = -(strafe*cos + forward*sin), z = forward*cos - strafe*sin.
  function inputToWorld (strafe, forward, yaw) {
    const a = Math.PI - yaw
    const sin = Math.sin(a)
    const cos = Math.cos(a)
    return { x: -(strafe * cos + forward * sin), z: forward * cos - strafe * sin }
  }

  function applyHeading (entity, strafe, forward, multiplier) {
    let speed = Math.sqrt(strafe * strafe + forward * forward)
    if (speed < 0.01) return new Vec3(0, 0, 0)

    speed = multiplier / Math.max(speed, 1)

    strafe *= speed
    forward *= speed

    const dir = inputToWorld(strafe, forward, entity.yaw)
    const vel = entity.vel
    vel.x += dir.x
    vel.z += dir.z
  }

  // Java's rule alone: a Bedrock server lets a player fall through an open trapdoor's cell, whatever is under it.
  const climbableTrapdoorFeature = supportFeature('climbableTrapdoor')
  const sprintSurvivesMinorCollision = supportFeature('sprintSurvivesMinorCollision')
  const sneakStopsSprinting = supportFeature('sneakStopsSprinting')
  const sneakSinksInWater = supportFeature('sneakSinksInWater')
  function isOnLadder (world, pos) {
    const block = world.getBlock(pos)
    if (!block) { return false }
    if (block.type === ladderId || block.type === vineId) { return true }
    if (scaffoldingId !== -1 && block.type === scaffoldingId) { return true }
    if (bedrockVineIds.has(block.type)) { return true }

    // Since 1.9, when a trapdoor satisfies the following conditions, it also becomes climbable:
    //  1. The trapdoor is placed directly above a ladder.
    //  2. The trapdoor is opened.
    //  3. The trapdoor and the ladder directly below it face the same direction.
    if (climbableTrapdoorFeature && trapdoorIds.has(block.type)) {
      const blockBelow = world.getBlock(pos.offset(0, -1, 0))
      if (blockBelow.type !== ladderId) { return false } // condition 1.
      const hatch = block.getProperties()
      const ladder = blockBelow.getProperties()
      // Before 1.13 the properties come from strings, so open is 'true' or 'false'
      if (hatch.open !== true && hatch.open !== 'true') { return false } // condition 2.
      if (hatch.facing !== ladder.facing) { return false } // condition 3
      return true
    }

    return false
  }

  function doesNotCollide (world, pos) {
    const pBB = getPlayerBB(pos)
    return !getSurroundingBBs(world, pBB).some(x => pBB.intersects(x)) && getWaterInBB(world, pBB).length === 0
  }

  // LocalPlayer.isHorizontalCollisionMinor: a collision counts as minor when the move that survived it still
  // points within 8 degrees of where the inputs wanted to go (brushing a wall), which keeps the sprint
  function isHorizontalCollisionMinor (entity, dx, dz) {
    // Use the same input-to-world transform as applyHeading so the desired direction matches where the move actually went
    // (an earlier local copy flipped the strafe sign, so diagonal input was compared against the wrong direction).
    const want = inputToWorld(entity.inputStrafe, entity.inputForward, entity.yaw)
    const wantSq = want.x * want.x + want.z * want.z
    const moveSq = dx * dx + dz * dz
    if (wantSq < 1e-5 || moveSq < 1e-5) return false
    const angle = Math.acos((want.x * dx + want.z * dz) / Math.sqrt(wantSq * moveSq))
    return angle < physics.minorCollisionAngle
  }

  // LocalPlayer.aiStep: the sprint key only starts a sprint with forward input and while not sneaking; a
  // sprint stops when the forward input ends, when sneaking (before 1.14: forward impulse below 0.8), or
  // after the previous tick's move hit something horizontally (a minor brush against a wall no longer
  // counts since 1.18). A held key starts the sprint again on the next tick that allows it. One
  // deliberate difference: the client keeps sprinting after the key is released until the forward input
  // ends, here releasing the key stops at once, which is what control.sprint has always meant.
  function updateSprinting (entity) {
    const hasForwardImpulse = entity.control.forward && !entity.control.back
    if (!entity.control.sprint) {
      entity.isSprinting = false
      return
    }
    if (!entity.isSprinting && entity.control.sprint && hasForwardImpulse && !entity.control.sneak) {
      entity.isSprinting = true
    }
    if (entity.isSprinting) {
      const collided = entity.isCollidedHorizontally && !(sprintSurvivesMinorCollision && entity.minorHorizontalCollision)
      if (!hasForwardImpulse || collided || (sneakStopsSprinting && entity.control.sneak)) entity.isSprinting = false
    }
  }

  function moveEntityWithHeading (entity, world, strafe, forward) {
    const vel = entity.vel
    const pos = entity.pos

    const gravityMultiplier = (vel.y <= 0 && entity.slowFalling > 0) ? physics.slowFalling : 1

    // Player.isAffectedByFluids is false while flying, so a flying player in water or lava takes
    // the flight movement below rather than the fluid one.
    if (!entity.flying && (entity.isInWater || entity.isInLava)) {
      // Water / Lava movement
      const lastY = pos.y
      let acceleration = physics.liquidAcceleration
      const inertia = entity.isInWater ? physics.waterInertia : physics.lavaInertia
      let horizontalInertia = inertia

      if (entity.isInWater) {
        let strider = Math.min(entity.depthStrider, 3)
        if (!entity.onGround) {
          strider *= 0.5
        }
        if (strider > 0) {
          horizontalInertia += (0.546 - horizontalInertia) * strider / 3
          acceleration += (0.7 - acceleration) * strider / 3
        }

        if (entity.dolphinsGrace > 0) horizontalInertia = 0.96
      }

      const isFalling = vel.y <= 0
      applyHeading(entity, strafe, forward, acceleration)
      moveEntity(entity, world, vel.x, vel.y, vel.z)
      if (fluidHeightFromFeet) {
        // LivingEntity.travelInWater / travelInLava (1.13+)
        const gravity = physics.gravity * gravityMultiplier
        if (!entity.isInWater) {
          // Entity.move refreshes the fluid state after moving when not in water
          // (LivingEntity.checkFallDamage), so the lava regime below sees the moved box
          entity.lavaHeight = scanFluid(world, getPlayerBB(pos).contract(0.001, 0.001, 0.001), (block) => block && lavaIds.includes(block.type)).height
        }
        // getFluidFallingAdjustedMovement: sink by gravity / 16, except the narrow band the game
        // clamps to -0.003 so a floating player does not creep down
        const fallingAdjusted = (y) => (isFalling && Math.abs(y - 0.005) >= 0.003 && Math.abs(y - gravity / 16) < 0.003) ? -0.003 : y - gravity / 16
        if (entity.isInWater) {
          vel.x *= horizontalInertia
          vel.y *= physics.waterInertia
          vel.z *= horizontalInertia
          vel.y = fallingAdjusted(vel.y)
        } else if (shallowLavaMovement && entity.lavaHeight <= physics.fluidJumpThreshold) {
          // Shallow-lava regime, 1.16+ only. Before 1.16 LivingEntity.travel has no shallow/deep split - lava always
          // takes the deep branch below (scale by lavaInertia, subtract gravity/4).
          vel.x *= physics.lavaInertia
          vel.y *= 0.8
          vel.z *= physics.lavaInertia
          vel.y = fallingAdjusted(vel.y) - gravity / 4
        } else {
          vel.x *= physics.lavaInertia
          vel.y *= physics.lavaInertia
          vel.z *= physics.lavaInertia
          vel.y -= gravity / 4
        }
      } else {
        vel.y *= inertia
        vel.y -= (entity.isInWater ? physics.waterGravity : physics.lavaGravity) * gravityMultiplier
        vel.x *= horizontalInertia
        vel.z *= horizontalInertia
      }

      if (entity.isCollidedHorizontally && doesNotCollide(world, pos.offset(vel.x, vel.y + 0.6 - pos.y + lastY, vel.z))) {
        vel.y = physics.outOfLiquidImpulse // jump out of liquid
      }
    } else if (entity.elytraFlying) {
      const {
        pitch,
        sinPitch,
        cosPitch,
        lookDir
      } = getLookingVector(entity)
      const horizontalSpeed = Math.sqrt(vel.x * vel.x + vel.z * vel.z)
      const cosPitchSquared = cosPitch * cosPitch
      vel.y += physics.gravity * gravityMultiplier * (-1.0 + cosPitchSquared * 0.75)
      // cosPitch is in [0, 1], so cosPitch > 0.0 is just to protect against
      // divide by zero errors
      if (vel.y < 0.0 && cosPitch > 0.0) {
        const movingDownSpeedModifier = vel.y * (-0.1) * cosPitchSquared
        vel.x += lookDir.x * movingDownSpeedModifier / cosPitch
        vel.y += movingDownSpeedModifier
        vel.z += lookDir.z * movingDownSpeedModifier / cosPitch
      }

      if (pitch > 0.0 && cosPitch > 0.0) {
        const lookDownSpeedModifier = horizontalSpeed * sinPitch * 0.04
        vel.x += -lookDir.x * lookDownSpeedModifier / cosPitch
        vel.y += lookDownSpeedModifier * 3.2
        vel.z += -lookDir.z * lookDownSpeedModifier / cosPitch
      }

      if (cosPitch > 0.0) {
        vel.x += (lookDir.x / cosPitch * horizontalSpeed - vel.x) * 0.1
        vel.z += (lookDir.z / cosPitch * horizontalSpeed - vel.z) * 0.1
      }

      vel.x *= 0.99
      vel.y *= 0.98
      vel.z *= 0.99
      moveEntity(entity, world, vel.x, vel.y, vel.z)

      if (entity.onGround) {
        entity.elytraFlying = false
      }
    } else {
      // Normal movement
      let acceleration = 0.0
      let inertia = 0.0
      const blockUnder = world.getBlock(pos.offset(0, -1, 0))
      // Player.travel wraps the move while flying and puts back the vertical velocity the tick
      // started with, damped, so it is read before anything below touches it.
      const flightEntryVelY = vel.y
      if (entity.onGround && blockUnder) {
        let playerSpeedAttribute
        if (!isBedrock && entity.attributes && entity.attributes[physics.movementSpeedAttribute]) {
          // Use server-side player attributes (Java shape: { value, modifiers }).
          playerSpeedAttribute = entity.attributes[physics.movementSpeedAttribute]
        } else {
          // Bedrock's server movement attribute is a different shape (current/min/max, no Java modifiers) and, fed
          // through the Java speed formula, would give Java speed; use the fitted Bedrock playerSpeed constant instead.
          // Java with no attribute also lands here.
          playerSpeedAttribute = attribute.createAttributeValue(physics.playerSpeed)
        }
        // Client-side sprinting (don't rely on server-side sprinting)
        // setSprinting in LivingEntity.java
        playerSpeedAttribute = attribute.deleteAttributeModifier(playerSpeedAttribute, physics.sprintingUUID) // always delete sprinting (if it exists)
        playerSpeedAttribute = attribute.deleteAttributeModifier(playerSpeedAttribute, physics.sprintingId) // and the server's own, by its 1.21+ id
        if (entity.isSprinting) {
          if (!attribute.checkAttributeModifier(playerSpeedAttribute, physics.sprintingUUID)) {
            playerSpeedAttribute = attribute.addAttributeModifier(playerSpeedAttribute, {
              uuid: physics.sprintingUUID,
              amount: physics.sprintSpeed,
              operation: 2
            })
          }
        }
        // Calculate what the speed is (0.1 if no modification)
        const attributeSpeed = attribute.getAttributeValue(playerSpeedAttribute)
        inertia = (blockSlipperiness[blockUnder.type] || physics.defaultSlipperiness) * 0.91
        acceleration = attributeSpeed * (0.1627714 / (inertia * inertia * inertia))
        if (acceleration < 0) acceleration = 0 // acceleration should not be negative
      } else if (entity.flying) {
        // Player.getFlyingSpeed: creative flight accelerates at the abilities' flying speed,
        // doubled while sprinting, in place of the 0.02 / 0.026 of a falling player.
        acceleration = entity.control.sprint ? entity.flyingSpeed * 2 : entity.flyingSpeed
        inertia = physics.airborneInertia
      } else {
        acceleration = physics.airborneAcceleration
        inertia = physics.airborneInertia

        if (entity.isSprinting) {
          const airSprintFactor = physics.airborneAcceleration * 0.3
          acceleration += airSprintFactor
        }
      }

      applyHeading(entity, strafe, forward, acceleration)

      if (!entity.flying && isOnLadder(world, pos)) {
        vel.x = math.clamp(-physics.ladderMaxSpeed, vel.x, physics.ladderMaxSpeed)
        vel.z = math.clamp(-physics.ladderMaxSpeed, vel.z, physics.ladderMaxSpeed)
        const onScaffolding = world.getBlock(pos).type === scaffoldingId
        // Sneaking holds a player on a ladder; on scaffolding it is how a player climbs down.
        const holds = entity.control.sneak && !(isBedrock && onScaffolding)
        // Bedrock has one speed for up and down: the climbing speed on a ladder or a vine, a slower one on scaffolding.
        const speed = isBedrock && !onScaffolding ? physics.ladderClimbSpeed : physics.ladderMaxSpeed
        vel.y = Math.max(vel.y, holds ? 0 : -speed)
        // A Bedrock player climbs with the whole of that speed: it is what this tick moves by, and gravity comes after.
        // On Java it is set once the player has moved, and gravity takes its part before the next tick. A jump off the
        // ground keeps its own speed for its first tick.
        const jumpsOff = entity.onGround && entity.control.jump
        if (isBedrock && !jumpsOff && (entity.isCollidedHorizontally || entity.control.jump)) vel.y = speed
        entity.fallDistance = 0
      }

      moveEntity(entity, world, vel.x, vel.y, vel.z)

      if (!isBedrock && !entity.flying && isOnLadder(world, pos) && (entity.isCollidedHorizontally ||
        (supportFeature('climbUsingJump') && entity.control.jump))) {
        vel.y = physics.ladderClimbSpeed // climb ladder
      }

      // Apply friction and gravity
      if (entity.flying) {
        vel.y = flightEntryVelY * 0.6
      } else {
        if (entity.levitation > 0) {
          vel.y += (0.05 * entity.levitation - vel.y) * 0.2
        } else {
          vel.y -= physics.gravity * gravityMultiplier
        }
        vel.y *= physics.airdrag
      }
      vel.x *= inertia
      vel.z *= inertia
      // 1.21.2+: the block step-on runs after travel's gravity/drag (applyEffectsFromBlocks after LivingEntity.travel), so
      // it reads the post-travel vel.y and the drag-reduced horizontal velocity.
      if (slimeStepOnAfterTravel) applyStepOn(entity, world)
    }
  }

  function isMaterialInBB (world, queryBB, types) {
    const cursor = new Vec3(0, 0, 0)
    for (cursor.y = Math.floor(queryBB.minY); cursor.y <= Math.floor(queryBB.maxY); cursor.y++) {
      for (cursor.z = Math.floor(queryBB.minZ); cursor.z <= Math.floor(queryBB.maxZ); cursor.z++) {
        for (cursor.x = Math.floor(queryBB.minX); cursor.x <= Math.floor(queryBB.maxX); cursor.x++) {
          const block = world.getBlock(cursor)
          if (block && types.includes(block.type)) return true
        }
      }
    }
    return false
  }

  function getLiquidHeightPcent (block) {
    return (getRenderedDepth(block) + 1) / 9
  }

  function getRenderedDepth (block) {
    if (!block) return -1
    if (waterLike.has(block.type)) return 0
    if (block.isWaterlogged) return 0
    if (!waterIds.includes(block.type) && !lavaIds.includes(block.type)) return -1
    const meta = block.metadata
    return meta >= 8 ? 0 : meta
  }

  function getFlow (world, block) {
    const curlevel = getRenderedDepth(block)
    const flow = new Vec3(0, 0, 0)
    for (const [dx, dz] of [[0, 1], [-1, 0], [0, -1], [1, 0]]) {
      const adjBlock = world.getBlock(block.position.offset(dx, 0, dz))
      const adjLevel = getRenderedDepth(adjBlock)
      if (adjLevel < 0) {
        if (adjBlock && adjBlock.boundingBox !== 'empty') {
          const adjLevel = getRenderedDepth(world.getBlock(block.position.offset(dx, -1, dz)))
          if (adjLevel >= 0) {
            const f = adjLevel - (curlevel - 8)
            flow.x += dx * f
            flow.z += dz * f
          }
        }
      } else {
        const f = adjLevel - curlevel
        flow.x += dx * f
        flow.z += dz * f
      }
    }

    if (block.metadata >= 8) {
      for (const [dx, dz] of [[0, 1], [-1, 0], [0, -1], [1, 0]]) {
        const adjBlock = world.getBlock(block.position.offset(dx, 0, dz))
        const adjUpBlock = world.getBlock(block.position.offset(dx, 1, dz))
        if ((adjBlock && adjBlock.boundingBox !== 'empty') || (adjUpBlock && adjUpBlock.boundingBox !== 'empty')) {
          flow.normalize().translate(0, -6, 0)
        }
      }
    }

    return flow.normalize()
  }

  // Since 1.13 (Entity.updateFluidHeightAndDoFluidPushing) a fluid counts as soon as its surface
  // is above the bottom of the box deflated by 0.001; before that (handleMaterialAcceleration)
  // the box was shrunk by 0.4 at the top and compared through ceil(maxY).
  const fluidHeightFromFeet = supportFeature('fluidHeightFromFeet')
  const shallowLavaMovement = supportFeature('shallowLavaMovement')

  function isWaterBlock (block) {
    return block && (waterIds.includes(block.type) || waterLike.has(block.type) || block.isWaterlogged)
  }

  function getWaterInBB (world, bb) {
    return getFluidInBB(world, bb, isWaterBlock)
  }

  function getFluidInBB (world, bb, isFluid) {
    return scanFluid(world, bb, isFluid).blocks
  }

  // Entity.updateFluidHeightAndDoFluidPushing: the fluid blocks the box is in, and how far the
  // highest fluid surface reaches above the bottom of the box
  function scanFluid (world, bb, isFluid) {
    const blocks = []
    let height = 0
    const cursor = new Vec3(0, 0, 0)
    for (cursor.y = Math.floor(bb.minY); cursor.y <= Math.floor(bb.maxY); cursor.y++) {
      for (cursor.z = Math.floor(bb.minZ); cursor.z <= Math.floor(bb.maxZ); cursor.z++) {
        for (cursor.x = Math.floor(bb.minX); cursor.x <= Math.floor(bb.maxX); cursor.x++) {
          const block = world.getBlock(cursor)
          if (isFluid(block)) {
            const fluidLevel = cursor.y + 1 - getLiquidHeightPcent(block)
            if (fluidHeightFromFeet ? fluidLevel >= bb.minY : Math.ceil(bb.maxY) >= fluidLevel) {
              blocks.push(block)
              height = Math.max(height, fluidLevel - bb.minY)
            }
          }
        }
      }
    }
    return { blocks, height }
  }

  function isInWaterApplyCurrent (world, bb, vel, pushed) {
    const acceleration = new Vec3(0, 0, 0)
    const waterBlocks = getWaterInBB(world, bb)
    const isInWater = waterBlocks.length > 0
    if (!pushed) return isInWater
    for (const block of waterBlocks) {
      const flow = getFlow(world, block)
      acceleration.add(flow)
    }

    const len = acceleration.norm()
    if (len > 0) {
      vel.x += acceleration.x / len * 0.014
      vel.y += acceleration.y / len * 0.014
      vel.z += acceleration.z / len * 0.014
    }
    return isInWater
  }

  physics.simulatePlayer = (entity, world) => {
    const vel = entity.vel
    const pos = entity.pos

    // Player.isPushedByFluid is false while flying, so currents leave a flying player alone.
    if (fluidHeightFromFeet) {
      const fluidBB = getPlayerBB(pos).contract(0.001, 0.001, 0.001)
      entity.isInWater = isInWaterApplyCurrent(world, fluidBB, vel, !entity.flying)
      const lava = scanFluid(world, fluidBB, (block) => block && lavaIds.includes(block.type))
      entity.isInLava = lava.blocks.length > 0
      entity.lavaHeight = lava.height
    } else {
      const waterBB = getPlayerBB(pos).contract(0.001, 0.401, 0.001)
      const lavaBB = getPlayerBB(pos).contract(0.1, 0.4, 0.1)
      entity.isInWater = isInWaterApplyCurrent(world, waterBB, vel, !entity.flying)
      entity.isInLava = isMaterialInBB(world, lavaBB, lavaIds)
    }

    if (entity.flying) {
      // LocalPlayer.aiStep: jump and sneak climb and descend at three times the flying speed,
      // added before the move so Player.travel damps it with the rest of the vertical velocity.
      const vertical = (entity.control.jump ? 1 : 0) - (entity.control.sneak ? 1 : 0)
      vel.y += vertical * Math.fround(entity.flyingSpeed * 3)
    }

    // LocalPlayer.aiStep: holding sneak in water pulls the player down (goDownInWater), unless flying.
    if (sneakSinksInWater && !entity.flying && entity.isInWater && entity.control.sneak) {
      vel.y -= 0.04
    }

    // Reset velocity component if it falls under the threshold
    if (Math.abs(vel.x) < physics.negligeableVelocity) vel.x = 0
    if (Math.abs(vel.y) < physics.negligeableVelocity) vel.y = 0
    if (Math.abs(vel.z) < physics.negligeableVelocity) vel.z = 0

    updateSprinting(entity)

    // Handle inputs
    // A flying player does not jump: LivingEntity.aiStep gates it on isAffectedByFluids, and
    // the jump key already climbs above.
    if (!entity.flying && (entity.control.jump || entity.jumpQueued)) {
      if (entity.jumpTicks > 0) entity.jumpTicks--
      if (entity.isInWater || entity.isInLava) {
        vel.y += 0.04
      } else if (entity.onGround && entity.jumpTicks === 0) {
        vel.y = Math.fround(0.42) * blockJumpFactor(world, entity)
        if (entity.jumpBoost > 0) {
          vel.y += 0.1 * entity.jumpBoost
        }
        if (entity.isSprinting) {
          const yaw = Math.PI - entity.yaw
          vel.x -= Math.sin(yaw) * 0.2
          vel.z += Math.cos(yaw) * 0.2
        }
        entity.jumpTicks = physics.autojumpCooldown
      }
    } else {
      entity.jumpTicks = 0 // reset autojump cooldown
    }
    entity.jumpQueued = false

    let strafe = (entity.control.right - entity.control.left) * 0.98
    let forward = (entity.control.forward - entity.control.back) * 0.98

    if (entity.control.sneak) {
      strafe *= physics.sneakSpeed
      forward *= physics.sneakSpeed
    }
    entity.inputStrafe = strafe
    entity.inputForward = forward

    entity.elytraFlying = entity.elytraFlying && entity.elytraEquipped && !entity.onGround && !entity.levitation

    if (entity.fireworkRocketDuration > 0) {
      if (!entity.elytraFlying) {
        entity.fireworkRocketDuration = 0
      } else {
        const { lookDir } = getLookingVector(entity)
        vel.x += lookDir.x * 0.1 + (lookDir.x * 1.5 - vel.x) * 0.5
        vel.y += lookDir.y * 0.1 + (lookDir.y * 1.5 - vel.y) * 0.5
        vel.z += lookDir.z * 0.1 + (lookDir.z * 1.5 - vel.z) * 0.5
        --entity.fireworkRocketDuration
      }
    }

    moveEntityWithHeading(entity, world, strafe, forward)

    return entity
  }

  return physics
}

function getEffectLevel (mcData, effectName, effects) {
  const effectDescriptor = mcData.effectsByName?.[effectName]
  if (!effectDescriptor) {
    return 0
  }
  const effectInfo = effects[effectDescriptor.id]
  if (!effectInfo) {
    return 0
  }
  return effectInfo.amplifier + 1
}

function getEnchantmentLevel (mcData, enchantmentName, enchantments) {
  const enchantmentDescriptor = mcData.enchantmentsByName?.[enchantmentName]
  if (!enchantmentDescriptor) {
    return 0
  }

  for (const enchInfo of enchantments) {
    if (typeof enchInfo.id === 'string') {
      if (enchInfo.id.includes(enchantmentName)) {
        return enchInfo.lvl
      }
    } else if (enchInfo.id === enchantmentDescriptor.id) {
      return enchInfo.lvl
    }
  }
  return 0
}

class PlayerState {
  constructor (bot, control) {
    // Prefer the bot's already-resolved registry: it is correct for every edition, whereas re-resolving by bot.version
    // is redundant on Java and picks the wrong edition on Bedrock (its version is a bare id). Fall back to minecraft-data
    // for bare, non-mineflayer callers that construct a PlayerState without a registry.
    const mcData = bot.registry ?? require('minecraft-data')(bot.version)
    const nbt = require('prismarine-nbt')

    // Input / Outputs
    this.pos = bot.entity.position.clone()
    this.vel = bot.entity.velocity.clone()
    this.onGround = bot.entity.onGround
    this.isInWater = bot.entity.isInWater
    this.isInLava = bot.entity.isInLava
    this.lavaHeight = bot.entity.lavaHeight ?? 0
    this.isInWeb = bot.entity.isInWeb
    this.fallDistance = bot.entity.fallDistance ?? 0
    this.supportingBlockPos = bot.entity.supportingBlockPos ?? null
    this.isCollidedHorizontally = bot.entity.isCollidedHorizontally
    this.minorHorizontalCollision = bot.entity.minorHorizontalCollision ?? false
    this.isCollidedVertically = bot.entity.isCollidedVertically
    this.isSprinting = bot.entity.isSprinting ?? false
    this.elytraFlying = bot.entity.elytraFlying
    this.jumpTicks = bot.jumpTicks
    this.jumpQueued = bot.jumpQueued
    this.fireworkRocketDuration = bot.fireworkRocketDuration

    // Input only (not modified)
    // The server owns these: it grants flight in the abilities packet and the client obeys.
    this.flying = bot.entity.flying ?? false
    this.flyingSpeed = bot.entity.flyingSpeed ?? 0.05
    this.attributes = bot.entity.attributes
    this.yaw = bot.entity.yaw
    this.pitch = bot.entity.pitch
    this.control = control

    // effects
    const effects = bot.entity.effects

    this.jumpBoost = getEffectLevel(mcData, 'JumpBoost', effects)
    this.speed = getEffectLevel(mcData, 'Speed', effects)
    this.slowness = getEffectLevel(mcData, 'Slowness', effects)

    this.dolphinsGrace = getEffectLevel(mcData, 'DolphinsGrace', effects)
    this.slowFalling = getEffectLevel(mcData, 'SlowFalling', effects)
    this.levitation = getEffectLevel(mcData, 'Levitation', effects)

    // armour enchantments
    const boots = bot.inventory.slots[8]
    if (boots && boots.nbt) {
      const simplifiedNbt = nbt.simplify(boots.nbt)
      const enchantments = simplifiedNbt.Enchantments ?? simplifiedNbt.ench ?? []
      this.depthStrider = getEnchantmentLevel(mcData, 'depth_strider', enchantments)
    } else {
      this.depthStrider = 0
    }

    // extra elytra requirements
    const item = bot.inventory.slots[6]
    this.elytraEquipped = item != null && item.name === 'elytra'
  }

  apply (bot) {
    bot.entity.position = this.pos
    bot.entity.velocity = this.vel
    bot.entity.onGround = this.onGround
    bot.entity.isInWater = this.isInWater
    bot.entity.isInLava = this.isInLava
    bot.entity.lavaHeight = this.lavaHeight
    bot.entity.isInWeb = this.isInWeb
    bot.entity.fallDistance = this.fallDistance
    bot.entity.supportingBlockPos = this.supportingBlockPos
    bot.entity.isCollidedHorizontally = this.isCollidedHorizontally
    bot.entity.minorHorizontalCollision = this.minorHorizontalCollision
    bot.entity.isCollidedVertically = this.isCollidedVertically
    bot.entity.isSprinting = this.isSprinting
    bot.entity.elytraFlying = this.elytraFlying
    bot.jumpTicks = this.jumpTicks
    bot.jumpQueued = this.jumpQueued
    bot.fireworkRocketDuration = this.fireworkRocketDuration
  }
}

module.exports = { Physics, PlayerState }
