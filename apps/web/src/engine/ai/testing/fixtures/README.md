# realHands.json

Landmark của MediaPipe Hand Landmarker 0.10.35 (Python, VIDEO mode, `numHands: 2`) trích từ video thật có điểm lâm sàng, lấy 15 FPS (một frame trong hai của video 30 FPS). Mỗi đoạn có `aspectRatio` (rộng / cao của video) và `frames`; mỗi frame là `[score, x0, y0, z0, …, x20, y20, z20]`, `null` khi không thấy tay.

| Đoạn | Video | Thời gian | Nội dung, đếm bằng mắt |
| --- | --- | --- | --- |
| `tappingIndex` | HUBU-FIS `CONTROL11_IZDA` (640×360), MDS-UPDRS 3.4 = 1 | 4.0–7.0 s | Gõ ngón cái vào ngón trỏ, quay nghiêng. Đoạn bắt đầu khi đang chạm; sau đó 3 lần chạm |
| `openCloseFull` | Mendeley `19 3.5HM-2Rys9S.MP4`, clip tay phải (480×660), MDS-UPDRS 3.5 tay phải: 3, 3, 2, 3, 3, 1 | 0.0–3.2 s | Nắm – mở bàn tay, nhìn thẳng, lòng bàn tay hướng camera. Bắt đầu khi đang nắm; 6 lần mở hết |

Nguồn:

- HUBU-FIS Finger Tapping dataset. Amo-Salas, García-Bustillo, Cubo; Universidad de Burgos. Zenodo, doi [10.5281/zenodo.17738775](https://doi.org/10.5281/zenodo.17738775), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- A low-cost quantitative continuous measurement of movements in the extremities of men with Parkinson's disease. Elshourbagy và cộng sự. Mendeley Data v5, doi [10.17632/brwhh42ztk.5](https://doi.org/10.17632/brwhh42ztk.5), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Clip tay phải: 0–11.8 s của video gốc, cắt vùng x 535–1015, y 0–660.
