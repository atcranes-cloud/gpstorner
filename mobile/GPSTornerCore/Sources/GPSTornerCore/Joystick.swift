import Foundation

/// Virtual joystick: x east, y north (both -1…1). Supports direction lock and auto-move (cruise).
public final class JoystickController {
    public private(set) var position: GeoPoint
    public private(set) var heading = 0.0
    public private(set) var speed = 0.0
    public private(set) var travelled = 0.0
    public var locked = false
    public var autoMove = false
    public var maxSpeed: Double
    public var sensitivity: Double
    public var deadZone: Double
    public var accel: Double
    private var input = (x: 0.0, y: 0.0)
    private var lastActive = (x: 0.0, y: 0.0)

    public init(start: GeoPoint, maxSpeed: Double, sensitivity: Double = 1, deadZone: Double = 0.08, accel: Double = 3) {
        position = start; self.maxSpeed = maxSpeed; self.sensitivity = sensitivity; self.deadZone = deadZone; self.accel = accel
    }

    public func setInput(x: Double, y: Double) {
        let mag = hypot(x, y)
        let k = mag > 1 ? 1 / mag : 1
        input = (x * k, y * k)
        if hypot(input.x, input.y) > deadZone { lastActive = input }
    }

    public func release() { setInput(x: 0, y: 0) }
    public func setPosition(_ p: GeoPoint) { position = p }

    private var effectiveInput: (x: Double, y: Double) {
        hypot(input.x, input.y) <= deadZone && autoMove ? lastActive : input
    }

    public func targetSpeed() -> Double {
        let inp = effectiveInput
        let mag = min(1, hypot(inp.x, inp.y))
        guard mag > deadZone else { return 0 }
        let norm = (mag - deadZone) / (1 - deadZone)
        return pow(norm, 1 / max(0.1, sensitivity)) * maxSpeed
    }

    @discardableResult
    public func step(_ dt: Double) -> (position: GeoPoint, heading: Double, speed: Double) {
        let inp = effectiveInput
        let target = targetSpeed()
        let delta = target - speed
        let maxDelta = accel * dt * (delta < 0 ? 2 : 1)
        speed = abs(delta) <= maxDelta ? target : speed + (delta > 0 ? maxDelta : -maxDelta)
        if !locked && hypot(inp.x, inp.y) > deadZone {
            heading = (atan2(inp.x, inp.y) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
        }
        if speed > 0 {
            let dist = speed * dt
            position = Geo.destination(position, bearing: heading, distance: dist)
            travelled += dist
        }
        return (position, heading, speed)
    }
}
