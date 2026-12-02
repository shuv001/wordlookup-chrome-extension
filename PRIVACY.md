# Privacy

WordLookup processes the English word selected by the user to provide a dictionary lookup.

## Data sent to third parties

When a lookup is requested, the selected word and the configured API key are sent to the relevant Merriam-Webster API endpoint. Pronunciation audio may be loaded from Merriam-Webster's media host.

## Local storage

The API keys entered by the user are stored in `chrome.storage.local` within the user's browser profile. They are not committed to this repository and this project does not operate a remote application server.

Chrome local extension storage should not be treated as an encrypted secrets vault. Users should protect their browser profile and follow the API provider's credential-security recommendations.

## Analytics

This project does not intentionally collect analytics or operate its own telemetry service.

## Contact

For privacy questions, open an issue in the project repository.
