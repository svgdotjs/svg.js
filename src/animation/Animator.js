import { globals } from '../utils/window.js'
import Queue from './Queue.js'

// Mark the end of the work queued before a draw. Work queued while drawing
// lands behind the marker and waits for the next frame. Nobody else holds
// these nodes, so no callback can cancel them and end the loop early (or never)
const timeoutsEnd = { prev: null, next: null }
const framesEnd = { prev: null, next: null }

const Animator = {
  nextDraw: null,
  frames: new Queue(),
  timeouts: new Queue(),
  immediates: new Queue(),
  timer: () => globals.window.performance || globals.window.Date,

  frame(fn) {
    // Store the node
    const node = Animator.frames.push({ run: fn })

    // Request an animation frame if we don't have one
    if (Animator.nextDraw === null) {
      Animator.nextDraw = globals.window.requestAnimationFrame(Animator._draw)
    }

    // Return the node so we can remove it easily
    return node
  },

  timeout(fn, delay) {
    delay = delay || 0

    // Work out when the event should fire
    const time = Animator.timer().now() + delay

    // Add the timeout to the end of the queue
    const node = Animator.timeouts.push({ run: fn, time: time })

    // Request another animation frame if we need one
    if (Animator.nextDraw === null) {
      Animator.nextDraw = globals.window.requestAnimationFrame(Animator._draw)
    }

    return node
  },

  immediate(fn) {
    // Add the immediate fn to the end of the queue
    const node = Animator.immediates.push(fn)
    // Request another animation frame if we need one
    if (Animator.nextDraw === null) {
      Animator.nextDraw = globals.window.requestAnimationFrame(Animator._draw)
    }

    return node
  },

  cancelFrame(node) {
    node != null && Animator.frames.remove(node)
  },

  clearTimeout(node) {
    node != null && Animator.timeouts.remove(node)
  },

  cancelImmediate(node) {
    node != null && Animator.immediates.remove(node)
  },

  _draw(now) {
    try {
      // Run all the timeouts we can run, if they are not ready yet, add them
      // to the end of the queue immediately! (bad timeouts!!! [sarcasm])
      let nextTimeout = null
      Animator.timeouts.push(timeoutsEnd)
      while ((nextTimeout = Animator.timeouts.shift()) !== timeoutsEnd) {
        // Run the timeout if its time, or push it to the end
        if (now >= nextTimeout.value.time) {
          nextTimeout.value.run()
        } else {
          Animator.timeouts.push(nextTimeout)
        }
      }

      // Run all of the animation frames
      let nextFrame = null
      Animator.frames.push(framesEnd)
      while ((nextFrame = Animator.frames.shift()) !== framesEnd) {
        nextFrame.value.run(now)
      }

      let nextImmediate = null
      while ((nextImmediate = Animator.immediates.shift())) {
        nextImmediate.value()
      }
    } finally {
      // Removing a marker that is not in the queue anymore does nothing
      Animator.timeouts.remove(timeoutsEnd)
      Animator.frames.remove(framesEnd)

      // Callback errors intentionally propagate. Always restore the scheduler
      // first so queued work can continue on a later frame.
      const pending =
        Animator.timeouts.first() ||
        Animator.frames.first() ||
        Animator.immediates.first()

      Animator.nextDraw = pending
        ? globals.window.requestAnimationFrame(Animator._draw)
        : null
    }
  }
}

export default Animator
