import { toGoogleAccount, toGoogleLocation, toGoogleReview, withoutGoogleTranslation } from './index';

describe('mappers de Google', () => {
  it('mapea una location completa y extrae el id de `locations/{id}`', () => {
    const mapped = toGoogleLocation({
      name: 'locations/12345',
      title: 'Sucursal Centro',
      storeCode: 'CENTRO',
      storefrontAddress: {
        addressLines: ['Av. Siempreviva 742'],
        locality: 'Springfield',
        administrativeArea: 'BA',
        postalCode: 'B1900',
      },
      metadata: {
        placeId: 'ChIJ123',
        mapsUri: 'https://maps.google.com/?cid=1',
        newReviewUri: 'https://search.google.com/local/writereview?placeid=ChIJ123',
        hasVoiceOfMerchant: true,
      },
    });

    expect(mapped).toEqual({
      name: 'locations/12345',
      locationId: '12345',
      title: 'Sucursal Centro',
      storeCode: 'CENTRO',
      placeId: 'ChIJ123',
      mapsUri: 'https://maps.google.com/?cid=1',
      newReviewUri: 'https://search.google.com/local/writereview?placeid=ChIJ123',
      address: 'Av. Siempreviva 742, Springfield, BA, B1900',
      hasVoiceOfMerchant: true,
    });
  });

  it('tolera una location sin metadata ni direccion', () => {
    const mapped = toGoogleLocation({ name: 'locations/9', title: 'Sin datos' });

    // newReviewUri ausente es un caso real: pasa con locations sin verificar.
    expect(mapped).toMatchObject({ newReviewUri: undefined, address: undefined, hasVoiceOfMerchant: false });
  });

  it('descarta recursos sin `name`, que es el identificador de Google', () => {
    expect(toGoogleLocation({ title: 'Sin nombre' })).toBeNull();
    expect(toGoogleAccount({ accountName: 'Sin nombre' })).toBeNull();
  });

  it('usa el nombre del recurso cuando falta el display name de la cuenta', () => {
    expect(toGoogleAccount({ name: 'accounts/77' })).toMatchObject({ displayName: 'accounts/77' });
  });

  describe('traducciones automaticas de Google en las reseñas', () => {
    it('deja solo el original cuando la traduccion va despues', () => {
      const comment =
        'Muy buena atención, los recomiendo\n\n(Translated by Google)\nVery good service, I recommend them';

      expect(withoutGoogleTranslation(comment)).toBe('Muy buena atención, los recomiendo');
    });

    it('deja solo el original cuando la traduccion va antes', () => {
      const comment = '(Translated by Google) Great place\n\n(Original)\nLindo lugar,\nvolveremos';

      expect(withoutGoogleTranslation(comment)).toBe('Lindo lugar,\nvolveremos');
    });

    it('reconoce la marca en español', () => {
      expect(withoutGoogleTranslation('Great shop\n\n(Traducido por Google)\nGran local')).toBe('Great shop');
    });

    it('no toca un texto sin traduccion, aunque tenga parentesis o varios parrafos', () => {
      const comment = 'Excelente (Original) atención.\n\nVolvería.\n(Translated by Google) no es una marca acá';

      expect(withoutGoogleTranslation(comment)).toBe(comment);
      expect(withoutGoogleTranslation(undefined)).toBeUndefined();
      expect(withoutGoogleTranslation('')).toBe('');
    });

    it('limpia el comentario de la reseña y el de la respuesta', () => {
      const review = toGoogleReview({
        reviewId: 'r1',
        name: 'accounts/1/locations/2/reviews/r1',
        starRating: 'FIVE',
        comment: 'Excelente atención!!\n\n(Translated by Google)\nExcellent service!!',
        reviewReply: { comment: '¡Gracias!\n\n(Translated by Google)\nThank you!', updateTime: '2026-11-01T10:00:00Z' },
      });

      expect(review?.comment).toBe('Excelente atención!!');
      expect(review?.reply?.comment).toBe('¡Gracias!');
    });
  });
});
