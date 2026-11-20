# tooling/templates

새 기능을 만들 때 복사하는 골격이다. 규약 원천은 루트 `ARCHITECTURE.md`.

| 템플릿 | 복사 대상 |
|---|---|
| `back-module/` | `back/api/src/modules/<name>/` |
| `front-feature/` | `front/web/src/features/<name>/` |
| `engine/` | `packages/shared/src/incubating/<name>/`(승격 전). 골든 테스트는 `packages/shared/test/<…>/<name>/` |

## .tpl 확장자

템플릿의 TypeScript는 `*.ts.tpl`이다. `baseApi`·`AppError`·`mapPgError` 같은 import 대상이 아직 없어서 typecheck·lint·vitest 대상에 들어가면 안 되기 때문이다. 복사하면서 `.tpl`을 떼어 낸다.

## 복사와 치환

| 자리표시자 | 치환 | 예(`claim-files`) |
|---|---|---|
| `__name__` | 소문자 kebab 이름(경로·파일명·import 경로) | `claim-files` |
| `__Name__` | PascalCase(타입·함수 이름) | `ClaimFiles` |
| `__camel__` | camelCase(변수·훅 이름) | `claimFiles` |

```
cp -R tooling/templates/back-module back/api/src/modules/<name>
cd back/api/src/modules/<name>
for f in *.ts.tpl; do mv "$f" "${f%.tpl}"; done
sed -i '' -e 's/__name__/<name>/g' -e 's/__Name__/<Name>/g' -e 's/__camel__/<camel>/g' *.ts
```

(위는 macOS `sed`. 파일명의 `__name__`은 `mv`로 직접 바꾼다.) 복사 후 `TODO` 주석을 모두 해결하고, 사용하지 않는 파일(작은 모듈의 `service.ts`, 단순 feature의 `model/`·`components/`)은 지운다. 템플릿의 `README.md`는 복사본에서 모듈 설명으로 바꾼다.
