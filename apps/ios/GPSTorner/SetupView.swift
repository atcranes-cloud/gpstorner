import SwiftUI

struct SetupView: View {
    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("iOS does not let any app change the iPhone's location by itself. GPSTorner moves the location of your own iPhone from a Mac, using Apple's developer tools. This app shows the location iOS currently reports, so you can check that it worked.")
                        .foregroundStyle(.secondary)
                }
                Section("On your Mac") {
                    step(1, "Install Xcode from the Mac App Store and open it once.")
                    step(2, "Install and open the GPSTorner desktop app.")
                }
                Section("On this iPhone") {
                    step(3, "Connect the iPhone to the Mac with a cable, unlock it and tap “Trust This Computer”.")
                    step(4, "Settings → Privacy & Security → Developer Mode → On, then restart and confirm.")
                }
                Section("Simulate") {
                    step(5, "In GPSTorner → Devices, turn on “Send simulation” for this iPhone.")
                    step(6, "Move the location in GPSTorner. This app should show the new position with the “Simulated” badge.")
                    step(7, "Use “Reset Location” in GPSTorner to return to the real GPS position.")
                }
                Section("Good to know") {
                    Text("Apps can detect a simulated location, and some apps refuse it. GPSTorner does not hide the simulation.")
                    Text("No Apple ID password or verification code is ever needed or stored by GPSTorner.")
                    Text("This app has no account, no analytics and sends nothing anywhere.")
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
            }
            .navigationTitle("Setup")
        }
    }

    private func step(_ n: Int, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(n)").font(.subheadline.bold()).frame(width: 24, height: 24).background(Circle().fill(Color("AccentColor").opacity(0.25)))
            Text(text)
        }
    }
}
