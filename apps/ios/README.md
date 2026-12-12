# GPSTorner for iPhone (location checker)

**What it is:** a small SwiftUI app that shows the location iOS currently reports to apps, with a
*Simulated / Real GPS* badge (`CLLocation.sourceInformation.isSimulatedBySoftware`, iOS 15+), accuracy and
a short history. Use it to verify that a simulation sent from the GPSTorner desktop app reached your iPhone.

**What it is not:** it does not change the iPhone's location. iOS does not allow any app to do that. The location
of your own iPhone is changed from a Mac with Apple's developer tooling (`xcrun devicectl device simulate location`),
which the GPSTorner desktop app runs for you.

No account, no analytics, no network access, no Apple ID password or verification code ever.

## Build & install on your own iPhone
Requirements: Mac with Xcode 16 or newer, iPhone with iOS 17+, a free or paid Apple developer account
signed in **in Xcode** (Xcode → Settings → Accounts – GPSTorner never asks for your Apple ID).

1. Open `GPSTorner.xcodeproj`.
2. Target *GPSTorner* → Signing & Capabilities → choose your Team. If the bundle id is taken, change
   `cz.gpstorner.ios` to something unique (e.g. `com.yourname.gpstorner`).
3. Connect the iPhone, enable Developer Mode, select it as run destination, press Run.
   With a free account the app must be re-installed every 7 days (Apple's rule).

Command line (simulator, no signing): 
`xcodebuild -project GPSTorner.xcodeproj -scheme GPSTorner -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build`

If the project does not open in your Xcode version, run `brew install xcodegen && xcodegen` here to regenerate it from `project.yml`.
