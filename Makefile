# Fellwood — a colony of seven
#
# test  run the entry's acceptance gate (syntax, render, determinism, dossier, screenshot caps)
# shots re-render screenshots/ from the game itself with real Chrome
# serve play it at http://localhost:8080

NODE := /opt/homebrew/opt/node@22/bin/node

.PHONY: test shots serve

test:
	@./verify.sh

shots:
	@zsh $(HOME)/OL-Virgin/scripts/makefun-shots.sh .

serve:
	@$(NODE) serve.ts
