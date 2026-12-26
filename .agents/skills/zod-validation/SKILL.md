---
name: zod-validation
description: "Use when authoring, migrating, or reviewing Zod v4 schemas, strict API request validation, type inference, codecs, error formatting, and boundary parsing tests."
category: external-reference
risk: low
source: https://github.com/anivar/zod-skill
tags: "[zod, validation, schemas, api, typescript]"
---

# Zod v4 — Validation aux frontières

> Provenance : adapté de `https://github.com/anivar/zod-skill` pour CleanMyMap (`zod ^4.6.7`).

## Syntaxe Zod v4 (éviter les API dépréciées v3)

- **Formats chaîne** : utiliser `z.email()`, `z.uuid()`, `z.url()`, `z.iso.datetime()` (pas `z.string().email()` / `.uuid()` / `.url()`).
- **Enums** : `z.enum(["a", "b"])` ou `z.enum(TSEnum)` (`z.nativeEnum()` est déprécié).
- **Erreurs** : paramètre `error` (`errorMap` supprimé, `message` déprécié).
- **Objets stricts** : préférer `z.strictObject({...})` (ou `.strict()`) sur les entrées HTTP/API non fiables pour refuser les champs inconnus.
- **Types utilitaires** : `z.int()`, `z.stringbool()`, `z.json()` (valide une valeur déjà parsée, ne parse pas une chaîne JSON), `z.discriminatedUnion("type", [...])`, `z.codec()` (parse/serialize bidirectionnel), `.pipe()` (parsing en étapes), `.brand<"Nom">()` (typage nominal).

## Architecture aux frontières

1. **Parser à la frontière** (route handler API, env, formulaire, réponse externe) et passer les données typées (`z.infer<typeof Schema>`) au domaine.
2. **Toujours `safeParse()`** sur les entrées non fiables ; ne jamais laisser `parse()` exposer une stack trace ou un détail interne en HTTP.
3. **Erreurs structurées** : utiliser `z.flattenError()` pour des journaux compacts et corrélés, sans refléter de secrets ni d'entrées brutes sensibles.
4. **Compatibilité** : évolutions additives uniquement (nouveaux champs `.optional()` pour préserver les snapshots/payloads historiques).
5. **Tests** : couvrir cas nominal, champs inconnus (rejet en mode strict), bornes min/max, `null` vs `undefined` vs `0`, enums invalides et format d'erreur retourné.
