#if FERNI_SENSOR_PACK
import Contacts
import CryptoKit
import Foundation

/// Privacy-preserving contact lookup token. Only SHA-256 URIs leave the device.
public struct HashedContactURI: Codable, Sendable, Equatable {
    public let contactUri: String
    public let relationshipHint: String?

    public init(contactUri: String, relationshipHint: String? = nil) {
        self.contactUri = contactUri
        self.relationshipHint = relationshipHint
    }
}

/// Resolves local Contacts entries into deterministic `urn:ferni:contact:sha256:<hex>` URIs
/// so raw phone numbers, emails, and address book names are never transmitted.
public actor ContactsBridge {
    private let store = CNContactStore()
    private let bundle: Bundle

    public init(bundle: Bundle = .main) {
        self.bundle = bundle
    }

    public static func hashedURI(forCanonicalIdentifier identifier: String) -> String {
        let normalized = identifier
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        let digest = SHA256.hash(data: Data(normalized.utf8))
        let hex = digest.map { String(format: "%02x", $0) }.joined()
        return "urn:ferni:contact:sha256:\(hex)"
    }

    public func resolveHashedURIs(matchingName query: String) async -> [HashedContactURI] {
        guard SensorPackGate.isSensorPackEnabled(bundle: bundle) else { return [] }
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        let keys: [CNKeyDescriptor] = [
            CNContactEmailAddressesKey as CNKeyDescriptor,
            CNContactPhoneNumbersKey as CNKeyDescriptor,
        ]
        let predicate = CNContact.predicateForContacts(matchingName: trimmed)
        guard let matches = try? store.unifiedContacts(matching: predicate, keysToFetch: keys) else {
            return []
        }

        var results: [HashedContactURI] = []
        for contact in matches.prefix(10) {
            if let email = contact.emailAddresses.first?.value as String? {
                results.append(HashedContactURI(contactUri: Self.hashedURI(forCanonicalIdentifier: email)))
            } else if let phone = contact.phoneNumbers.first?.value.stringValue {
                let digits = phone.filter(\.isNumber)
                if !digits.isEmpty {
                    results.append(HashedContactURI(contactUri: Self.hashedURI(forCanonicalIdentifier: digits)))
                }
            }
        }
        return results
    }
}
#endif
