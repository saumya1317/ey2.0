<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/drive/1KBGn1qh445EvXE0t_Q_eCNvlY3Aq1yXe

## Run Locally

**Prerequisites:**  Node.js

1. Install dependencies:
   `npm install`
2. Set up environment variables:
   - Copy `.env.example` to `.env`
   - Get your Gemini API key from [Google AI Studio](https://aistudio.google.com/)
   - Add your API key to the `.env` file
3. Run the app:
   `npm run dev`

## Environment Variables

The application requires the following environment variables:

- `GEMINI_API_KEY` - Your Google Gemini API key
- `API_KEY` - Alternative API key variable (used in some parts of the code)

See `.env.example` for a template.