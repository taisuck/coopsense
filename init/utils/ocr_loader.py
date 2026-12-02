from pathlib import Path

import pytesseract
# from pdf2image import convert_from_path
from kiwipiepy import Kiwi
from langchain_core.documents import Document
from pdf2image import convert_from_path, pdfinfo_from_path

pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

kiwi = Kiwi()


def fix_spacing(text: str) -> str:
    """줄 단위로 띄어쓰기를 교정하고 빈 줄은 제거한다."""
    return "\n".join(
        kiwi.space(line.strip(), reset_whitespace=True)
        for line in text.splitlines()
        if line.strip()
    )


def load_pdf_with_ocr(
    pdf_path: str | Path,
    dpi: int = 300,
    lang: str = "kor+eng",
    poppler_path: str | None = None,
    correct_spacing: bool = True,
) -> list[Document]:
    """PDF를 페이지별 이미지로 변환해 OCR한 뒤 Document 리스트를 반환한다."""
    pdf_path = Path(pdf_path)
    if not pdf_path.is_file():
        raise FileNotFoundError(f"PDF 파일이 없습니다: {pdf_path}")

    total_pages = pdfinfo_from_path(pdf_path, poppler_path=poppler_path)["Pages"]
    config = "--oem 1 --psm 6 -c preserve_interword_spaces=1"
    documents: list[Document] = []

    for page_no in range(1, total_pages + 1):
        # 한 페이지씩 변환해 메모리 사용량을 줄인다
        image = convert_from_path(
            pdf_path,
            dpi=dpi,
            first_page=page_no,
            last_page=page_no,
            grayscale=True,
            poppler_path=poppler_path,
        )[0]

        text = pytesseract.image_to_string(image, lang=lang, config=config)
        image.close()

        if correct_spacing:
            text = fix_spacing(text)
        text = text.strip()

        if not text:  # 빈 페이지 제외
            continue

        documents.append(
            Document(
                page_content=text,
                metadata={
                    "source": str(pdf_path),
                    "page": page_no - 1,        # PyPDFLoader처럼 0부터 시작
                    "page_label": str(page_no), # PDF상의 순번 (1부터)
                    "total_pages": total_pages,
                },
            )
        )

    return documents