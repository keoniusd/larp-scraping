import anthropic


class HookRemixer:
    def __init__(self, api_key: str):
        self.client = anthropic.Anthropic(api_key=api_key)

    def remix(self, hook: str) -> list:
        prompt = f"""you're a content strategist for faceless entrepreneurship and luxury lifestyle tiktok accounts.

rewrite this tiktok hook 3 ways. rules:
- all lowercase, zero emojis
- natural gen z tone (not cringe, just real)
- viewer-focused — no "i" or "my", speak directly to them
- entrepreneurship / money / luxury / mindset angle
- punchy, under 12 words each
- use a different hook type for each:
  1. curiosity gap (what they never told you...)
  2. bold statement (most people get this wrong...)
  3. direct address (if you're doing this you're losing...)

original: "{hook}"

output exactly 3 lines. one rewrite per line. nothing else."""

        msg = self.client.messages.create(
            model='claude-haiku-4-5-20251001',
            max_tokens=200,
            messages=[{'role': 'user', 'content': prompt}],
        )

        text = msg.content[0].text.strip()
        lines = [ln.strip() for ln in text.split('\n') if ln.strip()]
        return lines[:3]
