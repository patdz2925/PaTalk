import ClockKit
import UIKit

final class ComplicationController: NSObject, CLKComplicationDataSource {
    private static let supportedFamilies: [CLKComplicationFamily] = [
        .modularSmall,
        .utilitarianSmall,
        .circularSmall,
        .extraLarge,
        .graphicCircular,
        .graphicCorner
    ]

    func getComplicationDescriptors(handler: @escaping ([CLKComplicationDescriptor]) -> Void) {
        let descriptor = CLKComplicationDescriptor(
            identifier: "patalk-launch",
            displayName: "PaTalk",
            supportedFamilies: Self.supportedFamilies
        )
        handler([descriptor])
    }

    func getTimelineEndDate(for complication: CLKComplication, withHandler handler: @escaping (Date?) -> Void) {
        // Static launcher complication: no future timeline updates needed.
        handler(nil)
    }

    func getPrivacyBehavior(
        for complication: CLKComplication,
        withHandler handler: @escaping (CLKComplicationPrivacyBehavior) -> Void
    ) {
        handler(.showOnLockScreen)
    }

    func getCurrentTimelineEntry(
        for complication: CLKComplication,
        withHandler handler: @escaping (CLKComplicationTimelineEntry?) -> Void
    ) {
        guard let template = makeTemplate(for: complication.family) else {
            handler(nil)
            return
        }
        handler(CLKComplicationTimelineEntry(date: Date(), complicationTemplate: template))
    }

    func getLocalizableSampleTemplate(
        for complication: CLKComplication,
        withHandler handler: @escaping (CLKComplicationTemplate?) -> Void
    ) {
        handler(makeTemplate(for: complication.family))
    }

    private func makeTemplate(for family: CLKComplicationFamily) -> CLKComplicationTemplate? {
        switch family {
        case .modularSmall:
            let image = UIImage(named: "PaTalkModular") ?? UIImage()
            return CLKComplicationTemplateModularSmallSimpleImage(
                imageProvider: CLKImageProvider(onePieceImage: image)
            )

        case .utilitarianSmall:
            let image = UIImage(named: "PaTalkUtilitarian") ?? UIImage()
            return CLKComplicationTemplateUtilitarianSmallFlat(
                textProvider: CLKSimpleTextProvider(text: "PaTalk"),
                imageProvider: CLKImageProvider(onePieceImage: image)
            )

        case .circularSmall:
            let image = UIImage(named: "PaTalkCircular") ?? UIImage()
            return CLKComplicationTemplateCircularSmallSimpleImage(
                imageProvider: CLKImageProvider(onePieceImage: image)
            )

        case .extraLarge:
            let image = UIImage(named: "PaTalkExtraLarge") ?? UIImage()
            return CLKComplicationTemplateExtraLargeSimpleImage(
                imageProvider: CLKImageProvider(onePieceImage: image)
            )

        case .graphicCircular:
            let image = UIImage(named: "PaTalkGraphicCircular") ?? UIImage()
            return CLKComplicationTemplateGraphicCircularImage(
                imageProvider: CLKFullColorImageProvider(fullColorImage: image)
            )

        case .graphicCorner:
            let image = UIImage(named: "PaTalkGraphicCorner") ?? UIImage()
            return CLKComplicationTemplateGraphicCornerTextImage(
                textProvider: CLKSimpleTextProvider(text: "PaTalk"),
                imageProvider: CLKFullColorImageProvider(fullColorImage: image)
            )

        default:
            return nil
        }
    }
}
