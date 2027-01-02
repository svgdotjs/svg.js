import { Controller, Ease, Stepper } from './Controller.js'
import { extend, register } from '../utils/adopter.js'
import { from, to } from '../modules/core/gradiented.js'
import { getOrigin, proportionalSize } from '../utils/utils.js'
import { noop, timeline } from '../modules/core/defaults.js'
import { registerMethods } from '../utils/methods.js'
import { rx, ry } from '../modules/core/circled.js'
import Animator from './Animator.js'
import Box from '../types/Box.js'
import EventTarget from '../types/EventTarget.js'
import Matrix from '../types/Matrix.js'
import Morphable, {
  TransformBag,
  ObjectBag,
  getClassForType
} from './Morphable.js'
import Point from '../types/Point.js'
import SVGNumber from '../types/SVGNumber.js'
import Timeline from './Timeline.js'

export default class Runner extends EventTarget {
  constructor(options) {
    super()

    // Store a unique id on the runner, so that we can identify it later
    this.id = Runner.id++

    // Ensure a default value
    options = options == null ? timeline.duration : options

    // Ensure that we get a controller
    options = typeof options === 'function' ? new Controller(options) : options

    // Declare all of the variables
    this._element = null
    this._timeline = null
    this._runnerInfo = null
    this.done = false
    this._queue = []

    // Work out the stepper and the duration
    this._duration = typeof options === 'number' && options
    this._isDeclarative = options instanceof Controller
    this._stepper = this._isDeclarative ? options : new Ease()

    // We copy the current values from the timeline because they can change
    this._history = {}

    // Store the state of the runner
    this.enabled = true
    this._time = 0
    this._lastTime = 0

    // At creation, the runner is in reset state
    this._reseted = true

    // Save transforms applied to this runner
    this.transforms = new Matrix()
    // Transform runners stay registered across seeks; these flags distinguish
    // cached transform data from whether it currently contributes to the DOM.
    this._isAbsoluteTransform = false
    this._hasTransform = false
    this._transformInitialised = false
    this._transformActive = false

    // A retired runner is one a timeline dropped for good. Only those may be
    // folded into an element's transform baseline. Being done is not enough:
    // a runner that reached its end can still be rewound or retargeted, and
    // folding it would leave its own transform in the baseline it composes on.
    this._retired = false

    // Looping variables
    this._reverse = false
    this._swing = false
    this._wait = 0
    this._times = 1

    // Stores how long a runner is stored after being done
    this._persist = this._isDeclarative ? true : null
  }

  static sanitise(duration, delay, when) {
    // Initialise the default parameters
    let times = 1
    let swing = false
    let wait = 0
    duration = duration ?? timeline.duration
    delay = delay ?? timeline.delay
    when = when || 'last'

    // If we have an object, unpack the values
    if (typeof duration === 'object' && !(duration instanceof Stepper)) {
      delay = duration.delay ?? delay
      when = duration.when ?? when
      swing = duration.swing || swing
      times = duration.times ?? times
      wait = duration.wait ?? wait
      duration = duration.duration ?? timeline.duration
    }

    return {
      duration: duration,
      delay: delay,
      swing: swing,
      times: times,
      wait: wait,
      when: when
    }
  }

  active(enabled) {
    if (enabled == null) return this.enabled
    this.enabled = enabled
    return this
  }

  /*
  Private Methods
  ===============
  Methods that shouldn't be used externally
  */
  addTransform(transform) {
    this.transforms.lmultiplyO(transform)
    this._transformInitialised = true
    this._transformActive = true
    return this
  }

  after(fn) {
    return this.on('finished', fn)
  }

  animate(duration, delay, when) {
    const o = Runner.sanitise(duration, delay, when)
    const runner = new Runner(o.duration)
    if (this._timeline) runner.timeline(this._timeline)
    if (this._element) runner.element(this._element)
    return runner.loop(o).schedule(o.delay, o.when)
  }

  clearTransform() {
    this.transforms = new Matrix()
    return this
  }

  delay(delay) {
    return this.animate(0, delay)
  }

  duration() {
    return this._times * (this._wait + this._duration) - this._wait
  }

  during(fn) {
    return this.queue(null, fn)
  }

  ease(fn) {
    this._stepper = new Ease(fn)
    return this
  }
  /*
  Runner Definitions
  ==================
  These methods help us define the runtime behaviour of the Runner or they
  help us make new runners from the current runner
  */

  element(element) {
    if (element == null) return this._element
    this._element = element
    element._prepareRunner()
    return this
  }

  finish() {
    // A timed runner ends at its duration, which keeps Infinity out of _time
    // and preserves time(), progress() and the persistence deadlines the
    // timeline derives from them. One looping forever has no such end and
    // still lands on Infinity.
    if (!this._isDeclarative) return this.time(this.duration())

    // A controller has no duration and settles only when handed dt = Infinity,
    // which every Stepper reads as "jump to the target and report done". The
    // clock must not keep that value though: rewinding a runner steps it by
    // `target - _time`, and Infinity - Infinity would strand it at NaN.
    const time = this._time
    this.step(Infinity)
    this._time = time
    return this
  }

  loop(times, swing, wait) {
    // Deal with the user passing in an object
    if (typeof times === 'object') {
      swing = times.swing
      wait = times.wait
      times = times.times
    }

    // Sanitise the values and store them
    this._times = times || Infinity
    this._swing = swing || false
    this._wait = wait || 0

    // Allow true to be passed
    if (this._times === true) {
      this._times = Infinity
    }

    return this
  }

  loops(p) {
    const loopDuration = this._duration + this._wait
    if (p == null) {
      const loopsDone = Math.floor(this._time / loopDuration)
      const relativeTime = this._time - loopsDone * loopDuration
      const position = relativeTime / this._duration
      return Math.min(loopsDone + position, this._times)
    }
    const whole = Math.floor(p)
    const partial = p % 1
    const time = loopDuration * whole + this._duration * partial
    return this.time(time)
  }

  persist(dtOrForever) {
    if (dtOrForever == null) return this._persist
    this._persist = dtOrForever
    return this
  }

  position(p) {
    // Get all of the variables we need
    const x = this._time
    const d = this._duration
    const w = this._wait
    const t = this._times
    const s = this._swing
    const r = this._reverse
    let position

    if (p == null) {
      /*
      This function converts a time to a position in the range [0, 1]
      The full explanation can be found in this desmos demonstration
        https://www.desmos.com/calculator/u4fbavgche
      The logic is slightly simplified here because we can use booleans
      */

      // Figure out the value without thinking about the start or end time
      const f = function (x) {
        const swinging = s * Math.floor((x % (2 * (w + d))) / (w + d))
        const backwards = (swinging && !r) || (!swinging && r)
        const uncliped =
          (Math.pow(-1, backwards) * (x % (w + d))) / d + backwards
        const clipped = Math.max(Math.min(uncliped, 1), 0)
        return clipped
      }

      // Figure out the value by incorporating the start time
      const endTime = t * (w + d) - w
      position =
        x <= 0
          ? Math.round(f(1e-5))
          : x < endTime
            ? f(x)
            : Math.round(f(endTime - 1e-5))
      return position
    }

    // Work out the loops done and add the position to the loops done
    // A finished runner has all loops done but is still in its last one
    const loopsDone = Math.min(Math.floor(this.loops()), t - 1)

    // A loop runs backwards when it is a swinging return trip or the runner is
    // reversed, but not when both apply because they cancel out
    const swinging = s && loopsDone % 2 === 1
    const backwards = (swinging && !r) || (!swinging && r)
    position = loopsDone + (backwards ? 1 - p : p)
    return this.loops(position)
  }

  progress(p) {
    if (p == null) {
      return Math.min(1, this._time / this.duration())
    }
    return this.time(p * this.duration())
  }

  /*
  Basic Functionality
  ===================
  These methods allow us to attach basic functions to the runner directly
  */
  queue(initFn, runFn, retargetFn, isTransform) {
    // A controller converges again once it has something new to chase. A timed
    // runner cannot: past its duration the position is pinned, so step() never
    // runs the queue again and would only rederive done on the very next frame.
    if (this._isDeclarative) this.done = false

    this._queue.push({
      initialiser: initFn || noop,
      runner: runFn || noop,
      retarget: retargetFn,
      isTransform: isTransform,
      initialised: false,
      finished: false
    })
    const timeline = this.timeline()
    timeline && this.timeline()._continue()
    return this
  }

  reset(deactivateTransform = false) {
    if (this._reseted) {
      const transformActive =
        !deactivateTransform && this._hasTransform && this.position() !== 0

      // Reversed runners can contribute at time zero before their queue has
      // ever run, so initialise their endpoint before reactivating them.
      if (transformActive && !this._transformInitialised) {
        this.step(0)
        this._reseted = true
        return this
      }

      if (transformActive !== this._transformActive) {
        this._transformActive = transformActive
        this._element && this._element._addRunner(this)
      }

      return this
    }

    if (!this._reseted) {
      this.time(0)
      this._reseted = true
    }

    if (deactivateTransform && this._transformActive) {
      this._transformActive = false
      this._element && this._element._addRunner(this)
    }

    return this
  }

  reverse(reverse) {
    this._reverse = reverse == null ? !this._reverse : reverse
    return this
  }

  schedule(timeline, delay, when) {
    // The user doesn't need to pass a timeline if we already have one
    if (!(timeline instanceof Timeline)) {
      when = delay
      delay = timeline
      timeline = this.timeline()
    }

    // If there is no timeline, yell at the user...
    if (!timeline) {
      throw Error('Runner cannot be scheduled without timeline')
    }

    // Schedule the runner on the timeline provided
    timeline.schedule(this, delay, when)
    return this
  }

  step(dt) {
    // If we are inactive, this stepper just gets skipped
    if (!this.enabled) return this

    const wasDone = this.done

    // Update the time and get the new position
    dt = dt == null ? 16 : dt
    this._time += dt
    const position = this.position()

    // Figure out if we need to run the stepper in this frame
    const running = this._lastPosition !== position && this._time >= 0
    this._lastPosition = position

    // Figure out if we just started
    const duration = this.duration()
    const justStarted = this._lastTime <= 0 && this._time > 0
    this._lastTime = this._time
    if (justStarted) {
      this.fire('start', this)
    }

    const declarative = this._isDeclarative
    this.done = !declarative && this._time >= duration

    // Runner is running. So its not in reset state anymore
    this._reseted = false
    const transformActive =
      this._hasTransform && (this._time > 0 || position !== 0)
    this._transformActive = transformActive

    let converged = false
    // Call initialise and the run function
    if (running || declarative) {
      this._initialise(running)

      // clear the transforms on this runner so they dont get added again and again
      this.transforms = new Matrix()
      converged = this._run(declarative ? dt : position)
      this._transformActive = transformActive

      this.fire('step', this)
    }
    // Timed runners finish at their endpoint. Controller runners instead use
    // convergence reported by their queued actions. Both paths emit the same
    // event exactly once for each transition into the completed state.
    this.done = this.done || (converged && declarative)
    if (this.done && !wasDone) {
      this.fire('finished', this)
    }
    return this
  }

  /*
  Runner animation methods
  ========================
  Control how the animation plays
  */
  time(time) {
    if (time == null) {
      return this._time
    }
    const dt = time - this._time
    this.step(dt)
    return this
  }

  timeline(timeline) {
    // check explicitly for undefined so we can set the timeline to null
    if (typeof timeline === 'undefined') return this._timeline
    this._timeline = timeline
    return this
  }

  unschedule() {
    const timeline = this.timeline()
    timeline && timeline.unschedule(this)
    return this
  }

  // Run each initialise function in the runner if required
  _initialise(running) {
    // If we aren't running, we shouldn't initialise when not declarative
    if (!running && !this._isDeclarative) return

    // Loop through all of the initialisers
    for (let i = 0, len = this._queue.length; i < len; ++i) {
      // Get the current initialiser
      const current = this._queue[i]

      // Determine whether we need to initialise
      const needsIt = this._isDeclarative || (!current.initialised && running)
      running = !current.finished

      // Call the initialiser if we need to
      if (needsIt && running) {
        current.initialiser.call(this)
        current.initialised = true
      }
    }
  }

  // Save a morpher to the morpher list so that we can retarget it later
  _rememberMorpher(method, morpher) {
    this._history[method] = {
      morpher: morpher,
      caller: this._queue[this._queue.length - 1]
    }

    // We have to resume the timeline in case a controller
    // is already done without being ever run
    // This can happen when e.g. this is done:
    //    anim = el.animate(new SVG.Spring)
    // and later
    //    anim.move(...)
    if (this._isDeclarative) {
      const timeline = this.timeline()
      timeline && timeline.play()
    }
  }

  // Try to set the target for a morpher if the morpher exists, otherwise
  // Run each run function for the position or dt given
  _run(positionOrDt) {
    // Run all of the _queue directly
    let allfinished = true
    for (let i = 0, len = this._queue.length; i < len; ++i) {
      // Get the current function to run
      const current = this._queue[i]

      // Controller actions report convergence independently and can stop once
      // complete. Timed callbacks still run at every sampled position, while
      // transforms must be regenerated because their matrix is cleared first.
      if (this._isDeclarative && current.finished && !current.isTransform) {
        continue
      }

      const converged = current.runner.call(this, positionOrDt)
      current.finished = current.finished || converged === true
      allfinished = allfinished && current.finished
    }

    // We report when all of the constructors are finished
    return allfinished
  }

  // do nothing and return false
  _tryRetarget(method, target, extra) {
    if (this._history[method]) {
      // if the last method wasn't even initialised, throw it away
      if (!this._history[method].caller.initialised) {
        const index = this._queue.indexOf(this._history[method].caller)
        this._queue.splice(index, 1)
        return false
      }

      // for the case of transformations, we use the special retarget function
      // which has access to the outer scope
      if (this._history[method].caller.retarget) {
        this._history[method].caller.retarget.call(this, target, extra)
        // for everything else a simple morpher change is sufficient
      } else {
        this._history[method].morpher.to(target)
      }

      this._history[method].caller.finished = false
      if (this._isDeclarative) this.done = false
      const timeline = this.timeline()
      timeline && timeline.play()
      return true
    }
    return false
  }
}

Runner.id = 0

export class FakeRunner {
  constructor(
    transforms = new Matrix(),
    id = -1,
    done = true,
    isAbsoluteTransform = false
  ) {
    this.transforms = transforms
    this.id = id
    this.done = done
    this._isAbsoluteTransform = isAbsoluteTransform
    this._transformActive = true
    // A fake runner only ever holds a frozen matrix, so it is always foldable
    this._retired = true
  }
}

extend([Runner, FakeRunner], {
  mergeWith(runner) {
    return new FakeRunner(
      this._isAbsoluteTransform
        ? this.transforms
        : runner.transforms.lmultiply(this.transforms),
      runner.id,
      true,
      runner._isAbsoluteTransform || this._isAbsoluteTransform
    )
  }
})

// FakeRunner.emptyRunner = new FakeRunner()

const lmultiply = (last, curr) => last.lmultiplyO(curr)
const getRunnerTransform = (runner) => runner.transforms
const isActiveTransform = (runner) => runner._transformActive

function activeTransformRunners(runners) {
  const activeRunners = runners.filter(isActiveTransform)
  let firstRunner = 0

  // An absolute transform replaces every transform before it, but keeping
  // those runners registered allows a backward seek to expose them again.
  for (let i = 0; i < activeRunners.length; ++i) {
    if (activeRunners[i]._isAbsoluteTransform) firstRunner = i
  }

  return activeRunners.slice(firstRunner)
}

function mergeTransforms() {
  // Find the matrix to apply to the element and apply it
  const runners = activeTransformRunners(this._transformationRunners.runners)
  const netTransform = runners
    .map(getRunnerTransform)
    .reduce(lmultiply, new Matrix())

  this.transform(netTransform)

  this._transformationRunners.merge()

  if (this._transformationRunners.length() === 1) {
    this._frameId = null
  }
}

// A matrix has more than one set of affine parameters: full turns are lost and
// turning by 180 degrees is the same as negating both scales. Choose the set
// with the rotation closest to the given angle
function rotateTowards(parameters, angle) {
  const halfTurns = Math.round((angle - parameters.rotate) / 180)
  parameters.rotate += halfTurns * 180

  if (halfTurns % 2) {
    parameters.scaleX *= -1
    parameters.scaleY *= -1
  }
}

export class RunnerArray {
  constructor() {
    this.runners = []
  }

  add(runner) {
    if (this.runners.includes(runner)) return

    this.runners.push(runner)

    return this
  }

  edit(id, newRunner) {
    const index = this.runners.findIndex((runner) => runner.id === id)
    if (index >= 0) this.runners.splice(index, 1, newRunner)
    return this
  }

  getByID(id) {
    return this.runners.find((runner) => runner.id === id)
  }

  length() {
    return this.runners.length
  }

  merge() {
    let lastRunner = null
    for (let i = 0; i < this.runners.length; ++i) {
      const runner = this.runners[i]

      // Only fold runners a timeline has retired for good. A runner that is
      // merely done can still be rewound, looped or retargeted, and it composes
      // on the baseline it would have been folded into.
      const condition =
        lastRunner &&
        runner.done &&
        lastRunner.done &&
        runner._retired &&
        lastRunner._retired

      if (condition) {
        this.remove(runner.id)
        const newRunner = runner.mergeWith(lastRunner)
        this.edit(lastRunner.id, newRunner)
        lastRunner = newRunner
        --i
      } else {
        lastRunner = runner
      }
    }

    return this
  }

  remove(id) {
    const index = this.runners.findIndex((runner) => runner.id === id)
    if (index >= 0) this.runners.splice(index, 1)
    return this
  }
}

registerMethods({
  Element: {
    animate(duration, delay, when) {
      const o = Runner.sanitise(duration, delay, when)
      const timeline = this.timeline()
      return new Runner(o.duration)
        .loop(o)
        .element(this)
        .timeline(timeline.play())
        .schedule(o.delay, o.when)
    },

    delay(by, when) {
      return this.animate(0, by, when)
    },

    _currentTransform(current) {
      const runners = this._transformationRunners.runners
      const currentIndex = runners.indexOf(current)

      return activeTransformRunners(
        // Registration order is composition order and can differ from runner
        // ids. Include the current runner for transforms queued earlier on it.
        runners.slice(0, currentIndex + 1)
      )
        .map(getRunnerTransform)
        .reduce(lmultiply, new Matrix())
    },

    _addRunner(runner) {
      if (
        this._transformationRunners.length() === 1 &&
        this._transformationRunners.runners[0].id === -1
      ) {
        // element() prepares transform composition before queued actions are
        // initialised. Refresh that untouched baseline here so direct changes
        // made between scheduling and the first frame are retained.
        this._transformationRunners.runners[0].transforms = new Matrix(this)
      }

      this._transformationRunners.add(runner)

      // Make sure that the runner merge is executed at the very end of
      // all Animator functions. That is why we use immediate here to execute
      // the merge right after all frames are run
      Animator.cancelImmediate(this._frameId)
      this._frameId = Animator.immediate(mergeTransforms.bind(this))
    },

    _prepareRunner() {
      if (this._frameId == null) {
        this._transformationRunners = new RunnerArray().add(
          new FakeRunner(new Matrix(this))
        )
      }
    }
  }
})

extend(Runner, {
  attr(a, v) {
    return this.styleAttr('attr', a, v)
  },

  // Add animatable styles
  css(s, v) {
    return this.styleAttr('css', s, v)
  },

  styleAttr(type, nameOrAttrs, val) {
    if (typeof nameOrAttrs === 'string') {
      return this.styleAttr(type, { [nameOrAttrs]: val })
    }

    const attrs = nameOrAttrs
    const history = this._history[type]
    // Generic retargeting replaces an uninitialised queue entry. Attribute and
    // style targets can be merged before their shared initialiser runs instead.
    if (history && !history.caller.initialised && history.caller.retarget) {
      history.caller.retarget.call(this, attrs)
      return this
    }
    if (this._tryRetarget(type, attrs)) return this

    let morpher = new Morphable(this._stepper).to(attrs)
    let keys = Object.keys(attrs)

    // Values of the last step and what the element made of them
    let values = {}
    let written = {}

    this.queue(
      function () {
        const current = this.element()[type](keys)

        // Go on with the exact value if the element only rounded it (e.g. colors).
        // Otherwise the small steps of controllers get lost
        for (const key in written) {
          if (current[key] === written[key]) current[key] = values[key]
        }

        morpher = morpher.from(current)
      },
      function (pos) {
        values = morpher.at(pos).valueOf()
        this.element()[type](values)
        if (this._isDeclarative) written = this.element()[type](keys)
        return morpher.done()
      },
      function (newToAttrs) {
        // Get the object from the morpher
        const mergedToAttrs = new ObjectBag(morpher.to()).valueOf()

        // Check if any keys were added or changed their type (e.g. color to none)
        const differences = Object.keys(newToAttrs).filter(
          (key) =>
            getClassForType(newToAttrs[key]) !== mergedToAttrs[key]?.constructor
        )

        // Merge in new attributes
        Object.assign(mergedToAttrs, newToAttrs)

        if (differences.length) {
          const from = morpher.from()

          // Values are matched by position, so these keys need a new morpher
          morpher = new Morphable(morpher.stepper()).to(mergedToAttrs)
          this._history[type].morpher = morpher
          written = {}

          // Merge the already initialized values with the ones of these keys
          if (from != null) {
            const oldFromAttrs = new ObjectBag(from).valueOf()
            const addedFromAttrs = this.element()[type](differences)
            morpher.from(Object.assign(oldFromAttrs, addedFromAttrs))
          }
        } else {
          // Change morpher target
          morpher.to(mergedToAttrs)
        }

        // Make sure that we save the work we did so we don't need it to do again
        keys = Object.keys(mergedToAttrs)
      }
    )

    this._rememberMorpher(type, morpher)
    return this
  },

  zoom(level, point) {
    if (this._tryRetarget('zoom', level, point)) return this

    let morpher = new Morphable(this._stepper).to(new SVGNumber(level))

    this.queue(
      function () {
        morpher = morpher.from(this.element().zoom())
      },
      function (pos) {
        this.element().zoom(morpher.at(pos), point)
        return morpher.done()
      },
      function (newLevel, newPoint) {
        point = newPoint
        morpher.to(newLevel)
      }
    )

    this._rememberMorpher('zoom', morpher)
    return this
  },

  /**
   ** absolute transformations
   **/

  //
  // M v -----|-----(D M v = F v)------|----->  T v
  //
  // 1. define the final state (T) and decompose it (once)
  //    t = [tx, ty, the, lam, sy, sx]
  // 2. on every frame: pull the current state of all previous transforms
  //    (M - m can change)
  //   and then write this as m = [tx0, ty0, the0, lam0, sy0, sx0]
  // 3. Find the interpolated matrix F(pos) = m + pos * (t - m)
  //   - Note F(0) = M
  //   - Note F(1) = T
  // 4. Now you get the delta matrix as a result: D = F * inv(M)

  transform(transforms, relative, affine) {
    // If we have a declarative function, we should retarget it if possible
    relative = transforms.relative || relative
    this._hasTransform = true
    this._isAbsoluteTransform = this._isAbsoluteTransform || !relative
    if (
      this._isDeclarative &&
      !relative &&
      this._tryRetarget('transform', transforms)
    ) {
      return this
    }

    // Parse the parameters
    const isMatrix = Matrix.isMatrixLike(transforms)
    affine =
      transforms.affine != null
        ? transforms.affine
        : affine != null
          ? affine
          : !isMatrix

    // Create a morpher and set its type
    const morpher = new Morphable(this._stepper).type(
      affine ? TransformBag : Matrix
    )
    const matrixMorpher = affine
      ? new Morphable(this._stepper).type(Matrix)
      : morpher

    let origin
    let element
    let current
    let currentAngle
    let startTransform

    function setup() {
      // make sure element and origin is defined
      element = element || this.element()
      origin = origin || getOrigin(transforms, element)

      startTransform = new Matrix(relative ? undefined : element)

      // add the runner to the element so it can merge transformations
      element._addRunner(this)
    }

    function run(pos) {
      // clear all other transforms before this in case something is saved
      // on this runner. We are absolute. We dont need these!
      if (!relative) this.clearTransform()

      const { x, y } = new Point(origin).transform(
        element._currentTransform(this)
      )

      const targetTransforms = { ...transforms, origin: [x, y] }
      // `relative: true` selects relative runner composition, but Matrix also
      // accepts `relative` as a translation alias where true becomes one unit.
      if (targetTransforms.relative === true) {
        delete targetTransforms.relative
      }
      let target = new Matrix(targetTransforms)
      let start = this._isDeclarative && current ? current : startTransform
      let activeMorpher = morpher

      if (affine) {
        const targetParameters = target.decompose(x, y)
        const startParameters = start.decompose(x, y)
        const parametersAreFinite = new TransformBag(targetParameters)
          .toArray()
          .concat(new TransformBag(startParameters).toArray())
          .every(Number.isFinite)

        // Singular matrices cannot always be decomposed into finite affine
        // parameters, so interpolate their six matrix components instead.
        if (!parametersAreFinite) {
          activeMorpher = matrixMorpher
        } else {
          target = targetParameters
          start = startParameters

          // Get the current and target angle as it was set
          const rTarget = target.rotate
          const rCurrent = start.rotate

          // Figure out the shortest path to rotate directly
          const possibilities = [rTarget - 360, rTarget, rTarget + 360]
          const distances = possibilities.map((a) => Math.abs(a - rCurrent))
          const shortest = Math.min(...distances)
          const index = distances.indexOf(shortest)
          target.rotate = possibilities[index]
        }
      }

      if (relative && activeMorpher === morpher) {
        // Keep full turns. The angle cannot just be overwritten, because flips
        // and skews can have a rotation, too
        if (!isMatrix) {
          rotateTowards(target, transforms.rotate || transforms.theta || 0)
        }
        if (this._isDeclarative && currentAngle != null) {
          rotateTowards(start, currentAngle)
        }
      }

      activeMorpher.from(start)
      activeMorpher.to(target)

      const affineParameters = activeMorpher.at(pos)
      currentAngle = affineParameters.rotate
      current = new Matrix(affineParameters)

      this.addTransform(current)
      element._addRunner(this)
      return activeMorpher.done()
    }

    function retarget(newTransforms) {
      // Retargeting is user-driven rather than frame-driven. Resolving every
      // time is both simpler and correct for zero-valued aliases and bounding
      // boxes that changed since the previous target was established.
      origin = getOrigin(newTransforms, element)
      transforms = { ...newTransforms }
    }

    this.queue(setup, run, retarget, true)
    this._isDeclarative && this._rememberMorpher('transform', morpher)
    return this
  },

  // Animatable x-axis
  x(x) {
    return this._queueNumber('x', x)
  },

  // Animatable y-axis
  y(y) {
    return this._queueNumber('y', y)
  },

  ax(x) {
    return this._queueNumber('ax', x)
  },

  ay(y) {
    return this._queueNumber('ay', y)
  },

  dx(x = 0) {
    return this._queueNumberDelta('x', x)
  },

  dy(y = 0) {
    return this._queueNumberDelta('y', y)
  },

  dmove(x, y) {
    return this.dx(x).dy(y)
  },

  _queueNumberDelta(method, to) {
    to = new SVGNumber(to)

    // Try to change the target if we have this method already registered
    if (this._tryRetarget(method, to)) return this

    // Make a morpher and queue the animation
    const morpher = new Morphable(this._stepper).to(to)
    let from = null
    this.queue(
      function () {
        from = this.element()[method]()
        morpher.from(from)
        morpher.to(from + to)
      },
      function (pos) {
        this.element()[method](morpher.at(pos))
        return morpher.done()
      },
      function (newTo) {
        morpher.to(from + new SVGNumber(newTo))
      }
    )

    // Register the morpher so that if it is changed again, we can retarget it
    this._rememberMorpher(method, morpher)
    return this
  },

  _queueObject(method, to) {
    // Try to change the target if we have this method already registered
    if (this._tryRetarget(method, to)) return this

    // Make a morpher and queue the animation
    const morpher = new Morphable(this._stepper).to(to)
    this.queue(
      function () {
        morpher.from(this.element()[method]())
      },
      function (pos) {
        this.element()[method](morpher.at(pos))
        return morpher.done()
      }
    )

    // Register the morpher so that if it is changed again, we can retarget it
    this._rememberMorpher(method, morpher)
    return this
  },

  _queueNumber(method, value) {
    return this._queueObject(method, new SVGNumber(value))
  },

  // Animatable center x-axis
  cx(x) {
    return this._queueNumber('cx', x)
  },

  // Animatable center y-axis
  cy(y) {
    return this._queueNumber('cy', y)
  },

  // Add animatable move
  move(x, y) {
    return this.x(x).y(y)
  },

  amove(x, y) {
    return this.ax(x).ay(y)
  },

  // Add animatable center
  center(x, y) {
    return this.cx(x).cy(y)
  },

  // Add animatable size
  size(width, height) {
    const size = proportionalSize(this._element, width, height)

    return this.width(size.width).height(size.height)
  },

  // Add animatable width
  width(width) {
    return this._queueNumber('width', width)
  },

  // Add animatable height
  height(height) {
    return this._queueNumber('height', height)
  },

  // Add animatable plot
  plot(a, b, c, d) {
    // Lines can be plotted with 4 arguments
    if (arguments.length === 4) {
      return this.plot([a, b, c, d])
    }

    if (this._tryRetarget('plot', a)) return this

    const morpher = new Morphable(this._stepper)
      .type(this._element.MorphArray)
      .to(a)

    this.queue(
      function () {
        morpher.from(this._element.array())
      },
      function (pos) {
        this._element.plot(morpher.at(pos))
        return morpher.done()
      }
    )

    this._rememberMorpher('plot', morpher)
    return this
  },

  // Add leading method
  leading(value) {
    return this._queueNumber('leading', value)
  },

  // Add animatable viewbox
  viewbox(x, y, width, height) {
    return this._queueObject('viewbox', new Box(x, y, width, height))
  },

  update(o) {
    if (typeof o !== 'object') {
      return this.update({
        offset: arguments[0],
        color: arguments[1],
        opacity: arguments[2]
      })
    }

    if (o.opacity != null) this.attr('stop-opacity', o.opacity)
    if (o.color != null) this.attr('stop-color', o.color)
    if (o.offset != null) this.attr('offset', o.offset)

    return this
  }
})

extend(Runner, { rx, ry, from, to })
register(Runner, 'Runner')
